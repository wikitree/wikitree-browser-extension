// Uploads a built zip to the Chrome Web Store and submits it for review.
// Used by .github/workflows/release.yml ("Build and release").
//
//   node scripts/publish-chrome.mjs --check        check access and the version number; changes nothing
//   node scripts/publish-chrome.mjs <file.zip>     do the same checks, then upload and submit for review
//
// Environment:
//   CHROME_SERVICE_ACCOUNT_JSON  the service account's JSON key (secret; never print it)
//   CHROME_PUBLISHER_ID          Developer Dashboard > Publisher > Settings
//   CHROME_ITEM_ID               the extension's ID in the store
//
// API reference: https://developer.chrome.com/docs/webstore/api/reference/rest

import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";

const API = "https://chromewebstore.googleapis.com";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/chromewebstore";
const POLL_SECONDS = Number(process.env.CHROME_POLL_SECONDS || 5);
const MAX_POLLS = 60;

function requiredEnv(name, hint) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. ${hint}`);
  return value;
}

function readServiceAccount() {
  const text = requiredEnv("CHROME_SERVICE_ACCOUNT_JSON", "It should be a repository secret.");
  let account;
  try {
    account = JSON.parse(text);
  } catch {
    // JSON.parse quotes part of its input in the error, so don't pass that on
    throw new Error("CHROME_SERVICE_ACCOUNT_JSON is not valid JSON. It should be the whole key file, as downloaded.");
  }
  if (!account.client_email || !account.private_key) {
    throw new Error("CHROME_SERVICE_ACCOUNT_JSON has no client_email or private_key. Is it a service account key?");
  }
  return account;
}

async function requestJson(label, url, options) {
  const response = await fetch(url, options);
  const text = await response.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    // leave body empty; a failure is reported from the raw text below
  }
  if (!response.ok) {
    const error = body.error;
    const message = error?.message || body.error_description || text.slice(0, 500);
    const details = error?.details ? `\n${JSON.stringify(error.details, null, 2)}` : "";
    throw new Error(`${label} failed (HTTP ${response.status}): ${message}${details}`);
  }
  return body;
}

async function getAccessToken({ client_email, private_key }) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(private_key, "base64url");
  const { access_token } = await requestJson("Signing in to Google", TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  if (!access_token) throw new Error("Signing in to Google returned no access token.");
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${access_token}`);
  return access_token;
}

function compareVersions(a, b) {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number));
  for (let i = 0; i < 4; i++) {
    const difference = (left[i] || 0) - (right[i] || 0);
    if (difference) return difference;
  }
  return 0;
}

function describeRevision(revision) {
  if (!revision) return "none";
  const versions = (revision.distributionChannels || []).map((channel) => channel.crxVersion).filter(Boolean);
  return `${versions.join(", ") || "unknown version"} (${revision.state})`;
}

function checkVersion(version, status) {
  const published = (status.publishedItemRevisionStatus?.distributionChannels || [])
    .map((channel) => channel.crxVersion)
    .filter(Boolean);
  const tooHigh = published.find((storeVersion) => compareVersions(version, storeVersion) <= 0);
  if (tooHigh) {
    throw new Error(
      `Version ${version} is not higher than ${tooHigh}, which is already in the store. ` +
        "Increase the version in src/manifest/manifest-chrome.json."
    );
  }
}

async function main() {
  const argument = process.argv[2];
  if (!argument) throw new Error("Usage: node scripts/publish-chrome.mjs --check | <file.zip>");
  const checkOnly = argument === "--check";

  const account = readServiceAccount();
  const publisherId = requiredEnv(
    "CHROME_PUBLISHER_ID",
    "Add it as a repository variable; the value is in the Chrome Developer Dashboard under Publisher > Settings."
  );
  const itemId = requiredEnv("CHROME_ITEM_ID", "It should be the extension's ID in the store.");
  const { name, version } = JSON.parse(await readFile("src/manifest/manifest-chrome.json", "utf8"));
  const zip = checkOnly ? null : await readFile(argument);

  const headers = { Authorization: `Bearer ${await getAccessToken(account)}` };
  const item = `publishers/${publisherId}/items/${itemId}`;
  const fetchStatus = () => requestJson("Reading the store status", `${API}/v2/${item}:fetchStatus`, { headers });

  const status = await fetchStatus();
  console.log(`Extension: ${name} ${version}`);
  console.log(`Published: ${describeRevision(status.publishedItemRevisionStatus)}`);
  console.log(`Submitted: ${describeRevision(status.submittedItemRevisionStatus)}`);
  checkVersion(version, status);
  if (status.submittedItemRevisionStatus?.state === "PENDING_REVIEW") {
    console.log(
      "::warning::An earlier version is still waiting for review. If the store refuses this one, " +
        "wait for that review or cancel it in the Developer Dashboard."
    );
  }
  if (checkOnly) {
    console.log("Access and version number are fine. Nothing was uploaded.");
    return;
  }

  const upload = await requestJson("Uploading", `${API}/upload/v2/${item}:upload`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/zip" },
    body: zip,
  });
  let uploadState = upload.uploadState;
  for (let i = 0; uploadState === "IN_PROGRESS" && i < MAX_POLLS; i++) {
    await new Promise((resolve) => setTimeout(resolve, POLL_SECONDS * 1000));
    uploadState = (await fetchStatus()).lastAsyncUploadState;
  }
  if (uploadState !== "SUCCEEDED") {
    throw new Error(`The upload did not succeed (state: ${uploadState}). Nothing was submitted for review.`);
  }
  console.log(`Uploaded ${version}.`);

  const result = await requestJson("Submitting for review", `${API}/v2/${item}:publish`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ publishType: "DEFAULT_PUBLISH" }),
  });
  for (const warning of result.warningInfo?.warnings || []) {
    console.log(`::warning::${warning.reason}: ${warning.description}`);
  }
  if (["REJECTED", "CANCELLED"].includes(result.state)) {
    throw new Error(`The submission was not accepted (state: ${result.state}).`);
  }
  console.log(`Submitted ${version} (state: ${result.state}). Google publishes it once it is approved.`);
}

main().catch((error) => {
  // %0A keeps a multi-line message in one GitHub annotation
  const message = process.env.GITHUB_ACTIONS ? error.message.replace(/\r?\n/g, "%0A") : error.message;
  console.log(`::error::${message}`);
  process.exitCode = 1;
});
