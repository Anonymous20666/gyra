import test from "node:test";
import assert from "node:assert/strict";
import {
  FALLBACK_API_TEMPLATES,
  STUDIO_ENGINE_SPECS,
  composeTemplatePrompt,
  computeCreditSummary,
  enrichStudioTemplates,
  filterTemplatesByCategory,
  stepCarouselIndex,
  validateGenerationInput,
  validateImageUploadFile,
} from "./studioCore";

test("enrichStudioTemplates maps all real API templates to local high-res assets without Unsplash URLs", () => {
  const rawWithUnsplash = FALLBACK_API_TEMPLATES.map((t) => ({
    ...t,
    previewBefore: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=600",
    previewAfter: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=600&sat=-100",
  }));

  const enriched = enrichStudioTemplates(rawWithUnsplash);
  assert.equal(enriched.length, 8);
  for (const item of enriched) {
    assert.ok(
      item.previewAfter.startsWith("/studio-templates/"),
      `Expected dedicated Studio asset, got ${item.previewAfter}`
    );
    assert.ok(
      item.previewBefore.startsWith("/studio-templates/"),
      `Expected dedicated Studio asset, got ${item.previewBefore}`
    );
    assert.equal(item.credits, STUDIO_ENGINE_SPECS.costUsd);
    assert.equal(item.modelDisplay, STUDIO_ENGINE_SPECS.shortModelName);
  }
  // Reimagine should lead the showcase order with authentic Before/After
  assert.equal(enriched[0].id, "reimagine");
  assert.equal(enriched[0].hasBeforeAfter, true);
});

test("filterTemplatesByCategory filters accurately and preserves All", () => {
  const all = enrichStudioTemplates(FALLBACK_API_TEMPLATES);
  assert.equal(filterTemplatesByCategory(all, "All").length, 8);
  const cinematic = filterTemplatesByCategory(all, "Cinematic");
  assert.equal(cinematic.length, 1);
  assert.equal(cinematic[0].id, "space");
  const photoEdit = filterTemplatesByCategory(all, "Photo Edit");
  assert.equal(photoEdit.length, 5);
});

test("composeTemplatePrompt appends style modifier cleanly without duplicates", () => {
  const base = "Reimagine this photo in a modern cinematic style.";
  const styled = composeTemplatePrompt(base, "70s");
  assert.ok(styled.includes("1970s warm Kodak street photography look"));
  assert.ok(!styled.includes(".."));

  // Re-applying same style should not duplicate modifier
  const again = composeTemplatePrompt(styled, "70s");
  assert.equal(again, styled);

  // Empty prompt returns empty
  assert.equal(composeTemplatePrompt("   ", "70s"), "");
});

test("validateGenerationInput enforces prompt requirement, length cap, and photo for animate-photo", () => {
  assert.equal(
    validateGenerationInput({
      prompt: "   ",
      workflow: "text-to-video",
      hasReferenceImage: false,
    }).ok,
    false
  );

  assert.equal(
    validateGenerationInput({
      prompt: "Subtle camera push in",
      workflow: "animate-photo",
      hasReferenceImage: false,
    }).ok,
    false
  );

  assert.equal(
    validateGenerationInput({
      prompt: "Subtle camera push in",
      workflow: "animate-photo",
      hasReferenceImage: true,
    }).ok,
    true
  );

  assert.equal(
    validateGenerationInput({
      prompt: "a".repeat(2001),
      workflow: "text-to-video",
      hasReferenceImage: false,
    }).ok,
    false
  );
});

test("computeCreditSummary calculates exact real render count and shortfall", () => {
  const zero = computeCreditSummary(0);
  assert.equal(zero.canAfford, false);
  assert.equal(zero.remainingRenders, 0);
  assert.equal(zero.shortfallUsd, 2);
  assert.equal(zero.costNgn, 3200);

  const partial = computeCreditSummary(1.5);
  assert.equal(partial.canAfford, false);
  assert.equal(partial.shortfallUsd, 0.5);

  const funded = computeCreditSummary(10);
  assert.equal(funded.canAfford, true);
  assert.equal(funded.remainingRenders, 5);
  assert.equal(funded.shortfallUsd, 0);
});

test("stepCarouselIndex wraps cyclically in both directions", () => {
  assert.equal(stepCarouselIndex(0, -1, 8), 7);
  assert.equal(stepCarouselIndex(7, 1, 8), 0);
  assert.equal(stepCarouselIndex(2, 2, 8), 4);
  assert.equal(stepCarouselIndex(0, 1, 0), 0);
});

test("validateImageUploadFile rejects non-images and oversized files", () => {
  assert.equal(validateImageUploadFile({ type: "application/pdf", size: 5000 }).ok, false);
  assert.equal(validateImageUploadFile({ type: "image/png", size: 12 * 1024 * 1024 }).ok, false);
  assert.equal(validateImageUploadFile({ type: "image/webp", size: 2 * 1024 * 1024 }).ok, true);
});
