import { describe, expect, it } from "vitest";

import {
  createEstimateCostSummary,
  createCostSummary,
  combineCostSummaries,
  estimateTextTokenCostUsd,
  normalizeGenerationUsage,
  resolvePricingModel,
} from "~/server/generate/pricing";

describe("resolvePricingModel", () => {
  it("keeps GPT-5.6 Terra on its own pricing tier", () => {
    expect(resolvePricingModel("gpt-5.6-terra")).toBe("gpt-5.6-terra");
    expect(resolvePricingModel("gpt-5.6-terra-2026-07-09")).toBe(
      "gpt-5.6-terra",
    );
  });

  it("keeps GPT-6.1 Sol apart from GPT-6 Sol, dated snapshots included", () => {
    expect(resolvePricingModel("gpt-6.1-sol")).toBe("gpt-6.1-sol");
    expect(resolvePricingModel("gpt-6.1-sol-2026-09-20")).toBe("gpt-6.1-sol");
    expect(resolvePricingModel("openai/gpt-6.1-sol")).toBe("gpt-6.1-sol");
    expect(resolvePricingModel("gpt-6-sol")).toBe("gpt-6-sol");
  });

  it("prices the GPT-5.6 alias as Sol", () => {
    expect(resolvePricingModel("gpt-5.6")).toBe("gpt-5.6-sol");
  });

  it("maps OpenRouter model ids onto their underlying pricing tier", () => {
    expect(resolvePricingModel("openai/gpt-5.4")).toBe("gpt-5.4");
    expect(resolvePricingModel("openai/gpt-5.6-terra")).toBe("gpt-5.6-terra");
  });

  it("does not substitute unrelated pricing for an unknown provider model", () => {
    expect(resolvePricingModel("anthropic/claude-opus-5")).toBeNull();
    expect(() =>
      estimateTextTokenCostUsd("anthropic/claude-opus-5", 1_000_000, 1_000_000),
    ).toThrow("Cost information is unavailable");
  });
});

describe("estimateTextTokenCostUsd", () => {
  it("uses GPT-5.6 Terra pricing for cost estimates", () => {
    const result = estimateTextTokenCostUsd(
      "gpt-5.6-terra",
      1_000_000,
      1_000_000,
    );

    expect(result.pricingModel).toBe("gpt-5.6-terra");
    expect(result.pricing.inputPerMillionUsd).toBe(2);
    expect(result.pricing.outputPerMillionUsd).toBe(12);
    expect(result.costUsd).toBe(14);
  });
});

describe("normalizeGenerationUsage", () => {
  it("retains null for missing or incomplete DeepSeek usage", () => {
    for (const usage of [
      null,
      undefined,
      {},
      { input_tokens: 10 },
      { output_tokens: 10 },
      { input_tokens: Number.NaN, output_tokens: 1 },
      { input_tokens: 1, output_tokens: -1 },
    ]) {
      expect(normalizeGenerationUsage(usage, undefined, "deepseek")).toBeNull();
    }
    expect(
      normalizeGenerationUsage(
        { input_tokens: 0, output_tokens: 0 },
        undefined,
        "deepseek",
      ),
    ).toMatchObject({ totalTokens: 0 });
  });

  it("maps API usage fields into the shared token usage shape", () => {
    const result = normalizeGenerationUsage({
      input_tokens: 120,
      output_tokens: 80,
      total_tokens: 200,
      input_tokens_details: {
        cached_tokens: 30,
      },
      output_tokens_details: {
        reasoning_tokens: 12,
      },
    });

    expect(result).toEqual({
      inputTokens: 120,
      outputTokens: 80,
      totalTokens: 200,
      cachedInputTokens: 30,
      reasoningTokens: 12,
    });
  });
});

describe("DeepSeek conservative peak pricing", () => {
  const models = [
    { model: "deepseek-flash", input: 0.3, cached: 0.006, output: 1.2 },
    { model: "deepseek-v4-pro", input: 1.32, cached: 0.044, output: 3.96 },
  ];

  it.each(models)(
    "recognizes and prices $model without cache hits",
    (entry) => {
      expect(resolvePricingModel(entry.model)).toBe(entry.model);
      const cost = createCostSummary({
        kind: "actual",
        model: entry.model,
        approximate: false,
        usage: {
          inputTokens: 1_000_000,
          outputTokens: 1_000_000,
          totalTokens: 2_000_000,
        },
      });
      expect(cost.amountUsd).toBeCloseTo(entry.input + entry.output, 12);
      expect(cost.kind).toBe("actual"); // Measured usage; billing remains approximate.
      expect(cost.approximate).toBe(true);
      expect(cost.display).toContain("conservative estimate");
      expect(cost.note).toContain("peak rates, not an exact bill");
    },
  );

  it.each(models)(
    "applies cache hits once and no cache-write premium for $model",
    (entry) => {
      const usage = normalizeGenerationUsage(
        {
          input_tokens: 1_000_000,
          input_tokens_details: {
            cached_tokens: 400_000,
            cache_write_tokens: 200_000,
          },
          output_tokens: 200_000,
          output_tokens_details: { reasoning_tokens: 150_000 },
          total_tokens: 1_200_000,
        },
        undefined,
        "deepseek",
      )!;
      expect(usage.reasoningTokens).toBe(150_000);
      expect(usage.totalTokens).toBe(1_200_000);
      const cost = createCostSummary({
        kind: "actual",
        model: entry.model,
        approximate: false,
        usage,
      });
      expect(cost.amountUsd).toBeCloseTo(
        0.6 * entry.input + 0.4 * entry.cached + 0.2 * entry.output,
        12,
      );
    },
  );

  it.each(models)(
    "prices fully cached input and clamps excessive hits for $model",
    (entry) => {
      const cost = createCostSummary({
        kind: "actual",
        model: entry.model,
        approximate: false,
        usage: {
          inputTokens: 1_000_000,
          cachedInputTokens: 2_000_000,
          outputTokens: 0,
          totalTokens: 1_000_000,
        },
      });
      expect(cost.amountUsd).toBeCloseTo(entry.cached, 12);
    },
  );

  it("preserves the conservative label and caller note across aggregated estimates", () => {
    const cost = createEstimateCostSummary({
      model: "deepseek-flash",
      explanationInputTokens: 100,
      graphStaticInputTokens: 200,
      approximate: true,
      note: "Some input tokens were approximated.",
    });
    expect(cost.note).toContain("Some input tokens were approximated.");
    expect(cost.note).toContain(
      "Conservative estimate using DeepSeek peak rates",
    );
    expect(cost.display).toContain("conservative estimate");
    const total = combineCostSummaries([cost, cost], "Usage unavailable.");
    expect(total.note).toContain("Usage unavailable.");
    expect(total.note).toContain("not an exact bill");
    expect(total.display).toContain("conservative estimate");
    expect(total.approximate).toBe(true);
  });

  it("does not turn measured tokens into estimated stages or reprice other models", () => {
    const stage = (model: string) =>
      createCostSummary({
        kind: "actual",
        model,
        approximate: false,
        usage: {
          inputTokens: 1_000_000,
          outputTokens: 1_000_000,
          totalTokens: 2_000_000,
        },
      });
    const original = stage("gpt-6-luna");
    expect(original.approximate).toBe(false);
    expect(original.note).toBeUndefined();
    expect(original.display).not.toContain("conservative");
    const combined = combineCostSummaries([original, stage("deepseek-flash")]);
    expect(combined.kind).toBe("actual");
    expect(combined.amountUsd).toBeCloseTo(0.6 + 1.5, 12);
    expect(combined.approximate).toBe(true);
    expect(combined.note).toContain("Conservative estimate");
  });
});

describe("createEstimateCostSummary", () => {
  it("returns an approximate estimate without multiplier-based math", () => {
    const result = createEstimateCostSummary({
      model: "gpt-5.6-terra",
      explanationInputTokens: 100,
      graphStaticInputTokens: 200,
      approximate: true,
    });

    expect(result.kind).toBe("estimate");
    expect(result.approximate).toBe(true);
    expect(result.usage.inputTokens).toBe(8_300);
    expect(result.usage.outputTokens).toBe(14_000);
    expect(result.note).toContain(
      "estimated output usage; actual usage may be higher",
    );
  });
});

describe("mixed-model measured costs", () => {
  it("applies cache read discounts, cache write rates, and the returned tier", () => {
    const cost = createCostSummary({
      kind: "actual",
      model: "gpt-5.6-terra",
      approximate: false,
      usage: {
        inputTokens: 1000,
        outputTokens: 100,
        totalTokens: 1100,
        cachedInputTokens: 400,
        cacheWriteTokens: 200,
        serviceTier: "priority",
      },
    });
    // 400 ordinary at $2 + 400 reads at $0.20 + 200 writes at $2.50 + output at $12, then Fast 2x.
    expect(cost.amountUsd).toBeCloseTo(
      ((400 * 2 + 400 * 0.2 + 200 * 2.5 + 100 * 12) * 2) / 1e6,
      10,
    );
  });
  it("prices Muse Ember with cheap cache reads and no cache-write premium", () => {
    expect(resolvePricingModel("muse-ember-1.0")).toBe("muse-ember-1.0");
    expect(resolvePricingModel("meta/muse-ember")).toBe("muse-ember-1.0");
    const { amountUsd } = createCostSummary({
      kind: "actual",
      model: "muse-ember-1.0",
      approximate: false,
      usage: {
        inputTokens: 1000,
        outputTokens: 100,
        totalTokens: 1100,
        cachedInputTokens: 400,
        cacheWriteTokens: 200,
      },
    });
    // 600 input at $0.10 + 400 reads at $0.004 + output at $0.50.
    expect(amountUsd).toBeCloseTo(
      (600 * 0.1 + 400 * 0.004 + 100 * 0.5) / 1e6,
      12,
    );
  });
  it("prices GPT-6.1 Sol cache reads at 0.05× input, GPT-6 Sol at 0.1×", () => {
    const cost = (model: string) =>
      createCostSummary({
        kind: "actual",
        model,
        approximate: false,
        usage: {
          inputTokens: 1000,
          outputTokens: 100,
          totalTokens: 1100,
          cachedInputTokens: 400,
          cacheWriteTokens: 200,
        },
      }).amountUsd;
    // 400 ordinary at $2 + 400 reads + 200 writes at $2.50 + output at $10.
    expect(cost("gpt-6.1-sol")).toBeCloseTo(
      (400 * 2 + 400 * 0.1 + 200 * 2.5 + 100 * 10) / 1e6,
      10,
    );
    expect(cost("gpt-6-sol")).toBeCloseTo(
      (400 * 2 + 400 * 0.2 + 200 * 2.5 + 100 * 10) / 1e6,
      10,
    );
  });
  it("adds Terra analysis and Luna graph costs without repricing combined tokens", () => {
    const stage = (model: string) =>
      createCostSummary({
        kind: "actual",
        model,
        approximate: false,
        usage: { inputTokens: 1000, outputTokens: 1000, totalTokens: 2000 },
      });
    const total = combineCostSummaries([
      stage("gpt-5.6-terra"),
      stage("gpt-5.6-luna"),
    ]);
    expect(total.amountUsd).toBeCloseTo(0.0154, 10);
    expect(total.pricingModel).toBe("gpt-5.6-terra + gpt-5.6-luna");
    expect(total.usage.totalTokens).toBe(4000);
  });
  it("prices mixed-model estimates by stage with an uncached-write upper bound", () => {
    const total = createEstimateCostSummary({
      model: "gpt-5.6-luna",
      analysisModel: "gpt-5.6-terra",
      explanationInputTokens: 1000,
      graphStaticInputTokens: 200,
      approximate: true,
    });
    expect(total.amountUsd).toBeCloseTo(
      (1000 * 2.5 + 8000 * 12 + 8200 * 0.25 + 6000 * 1.2) / 1e6,
      10,
    );
  });
});

describe("GPT-6 Luna pricing", () => {
  it.each(["gpt-6-luna", "gpt-6-luna-2026-09-22", "openai/gpt-6-luna"])(
    "resolves %s without falling back to an older model",
    (model) => {
      expect(resolvePricingModel(model)).toBe("gpt-6-luna");
      expect(
        estimateTextTokenCostUsd(model, 1_000_000, 1_000_000).costUsd,
      ).toBeCloseTo(0.6);
      expect(
        estimateTextTokenCostUsd(model, 1_000_000, 1_000_000, "priority")
          .costUsd,
      ).toBeCloseTo(1.2);
    },
  );
  it.each(["default", "priority", "fast"])(
    "prices cache reads/writes at the returned %s tier",
    (serviceTier) => {
      const cost = createCostSummary({
        kind: "actual",
        model: "gpt-6-luna",
        approximate: false,
        usage: {
          inputTokens: 1000,
          outputTokens: 100,
          totalTokens: 1100,
          cachedInputTokens: 400,
          cacheWriteTokens: 200,
          serviceTier,
        },
      });
      expect(cost.amountUsd).toBeCloseTo(
        ((400 * 0.1 + 400 * 0.01 + 200 * 0.125 + 100 * 0.5) / 1e6) *
          (serviceTier === "default" ? 1 : 2),
        10,
      );
      expect(cost.approximate).toBe(false);
    },
  );
  it("includes Fast cache-write pricing in a one-pass reservation", () => {
    const cost = createEstimateCostSummary({
      model: "gpt-6-luna",
      singlePass: true,
      explanationInputTokens: 1000,
      graphStaticInputTokens: 200,
      approximate: true,
      analysisServiceTier: "priority",
      graphServiceTier: "priority",
    });
    expect(cost.amountUsd).toBeCloseTo(
      ((1000 * 0.125 + 8000 * 0.5) * 2) / 1e6,
      10,
    );
  });
});
