/* What someone typed or pasted as the place a link goes to. */

const WEB_ADDRESS = /^(?:https?:\/\/|www\.)\S+$/i;

// An address without http, such as google.com or example.co.uk/page?x=1. The ending is in small letters, so that
// "J.Smith" and "St.Louis" are still names.
const BARE_ADDRESS = /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/;
const isBareAddress = (value) => {
  const host = value.split(/[/?#:]/)[0];
  const ending = host.slice(host.lastIndexOf(".") + 1);
  return ending === ending.toLowerCase() && BARE_ADDRESS.test(value.replace(host, host.toLowerCase()));
};

/** {target, external}: a WikiTree page's name, or the whole address of another website. */
export function readTarget(text) {
  const typed = text.trim();
  const value = isBareAddress(typed) || /^www\./i.test(typed) ? `https://${typed}` : typed;
  const page = value.match(/^https?:\/\/(?:www\.)?wikitree\.com\/wiki\/([^?#]+)$/i);
  if (page) {
    try {
      return { target: decodeURIComponent(page[1]).replace(/_/g, " "), external: false };
    } catch {
      return { target: page[1], external: false };
    }
  }
  return { target: value, external: WEB_ADDRESS.test(value) };
}
