import test from "node:test";
import assert from "node:assert/strict";
import {
  isValidHeaderToken,
  looksLikeMaskedKey,
  validateApiKeyForEndpoint,
} from "./validation";
import { getEndpointById } from "./gyraCatalog";
import { parseSseChunk } from "./streaming";

test("rejects masked API key previews containing Unicode bullets before fetch", () => {
  const chatEndpoint = getEndpointById("chat-completions");
  const masked = "gyra_9f3k2m8x1q••••••••a4c9";

  assert.equal(looksLikeMaskedKey(masked), true);
  assert.equal(isValidHeaderToken(masked), false);

  const result = validateApiKeyForEndpoint(masked, chatEndpoint);
  assert.equal(result.valid, false);
  assert.equal(result.level, "error");
  assert.match(result.message, /masked key preview/i);
});

test("rejects non-ISO-8859-1 or whitespace credentials in headers", () => {
  const chatEndpoint = getEndpointById("chat-completions");
  const badUnicode = "gyra_validprefix_\u2026ellipsis1234";
  const badSpace = "gyra_validprefix with space 1234";

  assert.equal(validateApiKeyForEndpoint(badUnicode, chatEndpoint).valid, false);
  assert.equal(validateApiKeyForEndpoint(badSpace, chatEndpoint).valid, false);
});

test("accepts valid ASCII API keys and enforces category prefixes", () => {
  const chatEndpoint = getEndpointById("chat-completions");
  const mediaEndpoint = getEndpointById("music-search");

  const aiKey = "gyra_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789";
  const mediaKey = "gyramedia_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789";

  assert.equal(validateApiKeyForEndpoint(aiKey, chatEndpoint).valid, true);
  assert.equal(validateApiKeyForEndpoint(mediaKey, mediaEndpoint).valid, true);
  assert.equal(validateApiKeyForEndpoint(aiKey, mediaEndpoint).valid, false);
  assert.equal(validateApiKeyForEndpoint(mediaKey, chatEndpoint).valid, false);
});

test("accepts server-resolved account keys and live session auth without raw secret", () => {
  const chatEndpoint = getEndpointById("chat-completions");
  const videoEndpoint = getEndpointById("video-generate");
  const statusEndpoint = getEndpointById("video-status");

  assert.equal(
    validateApiKeyForEndpoint("", chatEndpoint, { selectedKeyId: "key_123" }).valid,
    true
  );
  assert.equal(
    validateApiKeyForEndpoint("", videoEndpoint, { usingSessionAuth: true }).valid,
    true
  );
  assert.equal(
    validateApiKeyForEndpoint("", statusEndpoint, { usingSessionAuth: true }).valid,
    true
  );
});

test("parseSseChunk handles OpenAI delta chunks and completion marker", () => {
  const incoming =
    'data: {"model":"gyra-1.0","choices":[{"delta":{"content":"Hello "}}]}\n\n' +
    'data: {"choices":[{"delta":{"content":"Vinsin!"}}]}\n\n' +
    "data: [DONE]\n\n";

  const parsed = parseSseChunk("", incoming);
  assert.equal(parsed.model, "gyra-1.0");
  assert.deepEqual(parsed.tokens, ["Hello ", "Vinsin!"]);
  assert.equal(parsed.done, true);
});
