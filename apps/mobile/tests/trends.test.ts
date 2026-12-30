import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyValue,
  parseReferenceRange,
  statusLabelFor,
} from "../src/utils/trends";

describe("parseReferenceRange", () => {
  it("parses inclusive ranges with hyphen, en dash, em dash, and commas", () => {
    assert.deepEqual(parseReferenceRange("70-100"), { min: 70, max:100 });
    assert.deepEqual(parseReferenceRange("0.4 \u2013 4.0"), { min: 0.4, max: 4.0 });
    assert.deepEqual(parseReferenceRange("1,000 \u2014 2,000"), { min: 1000, max: 2000 });
    assert.deepEqual(parseReferenceRange("  -5 - +5 "), { min: -5, max: 5 });
  });

  it("parses upper and lower bound expressions and remembers exclusivity", () => {
    assert.deepEqual(parseReferenceRange("<200"), { max: 200, exclusiveMax: true });
    assert.deepEqual(parseReferenceRange("<=5"), { max: 5, exclusiveMax: false });
    assert.deepEqual(parseReferenceRange(">40"), { min: 40, exclusiveMin: true });
    assert.deepEqual(parseReferenceRange(">=3"), { min: 3, exclusiveMin: false });
  });

  it("rejects empty, malformed, and reversed ranges", () => {
    assert.equal(parseReferenceRange(undefined), null);
    assert.equal(parseReferenceRange(null), null);
    assert.equal(parseReferenceRange(""), null);
    assert.equal(parseReferenceRange("normal"), null);
    assert.equal(parseReferenceRange("100-70"), null);
    assert.equal(parseReferenceRange("70-"), null);
  });
});

describe("classifyValue", () => {
  it("classifies values against inclusive ranges", () => {
    assert.equal(classifyValue(69, "70-100"), "low");
    assert.equal(classifyValue(70, "70-100"), "normal");
    assert.equal(classifyValue(100, "70-100"), "normal");
    assert.equal(classifyValue(101, "70-100"), "high");
  });

  it("respects exclusive bounds", () => {
    assert.equal(classifyValue(199, "<200"), "normal");
    assert.equal(classifyValue(200, "<200"), "high");
    assert.equal(classifyValue(200, "<=200"), "normal");
    assert.equal(classifyValue(201, "<=200"), "high");
    assert.equal(classifyValue(41, ">40"), "normal");
    assert.equal(classifyValue(40, ">40"), "low");
    assert.equal(classifyValue(40, ">=40"), "normal");
    assert.equal(classifyValue(39, ">=40"), "low");
  });

  it("returns unknown for invalid values or unparseable ranges", () => {
    assert.equal(classifyValue(Number.NaN, "70-100"), "unknown");
    assert.equal(classifyValue(Number.POSITIVE_INFINITY, "70-100"), "unknown");
    assert.equal(classifyValue(90, null), "unknown");
    assert.equal(classifyValue(90, "not a range"), "unknown");
  });
});

describe("statusLabelFor", () => {
  it("maps every status to a user-facing label", () => {
    assert.equal(statusLabelFor("normal"), "Normal");
    assert.equal(statusLabelFor("high"), "High");
    assert.equal(statusLabelFor("low"), "Low");
    assert.equal(statusLabelFor("unknown"), "Unknown");
  });
});
