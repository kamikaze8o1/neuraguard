import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sha256Hex } from "../../lib/probe/spectral/sha256";

describe("sha256", () => {
  it("matches the NIST abc vector", () => {
    assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("matches the empty-string vector", () => {
    assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});
