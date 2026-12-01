const base = require("./jest.config");

module.exports = {
  ...base,
  testPathIgnorePatterns: ["/node_modules/"],
  moduleNameMapper: { "\\.(css|less)$": "<rootDir>/src/testing/styleMock.js" },
  // (.mjs too: Jest resolves d3's "exports" to dist/*.mjs, which must be compiled like the rest)
  transform: { "^.+\\.m?js$": ["babel-jest", { presets: ["@babel/preset-env"] }] },
  transformIgnorePatterns: ["/node_modules/(?!(?:d3-[^/]+|internmap|delaunator|robust-predicates)/)"],
  testMatch: ["**/chat_chart_rendering.integration.test.js"],
};
