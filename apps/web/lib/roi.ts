// Merchant ROI calculation: connects FitProof's real Go SSE + SHA-256 cache
// telemetry to honest e-commerce economics. Zero dependencies, zero fabricated
// scores. Every output is derived strictly from the supplied inputs; the only
// modeled values are the clearly-labeled retail return-reduction assumptions.

export type ROIResult = {
  /** Effective cache-hit rate used (0-1). */
  cacheHitRate: number;
  /** "measured" when derived from 2+ completed session runs, "modeled" otherwise. */
  cacheHitRateMode: "measured" | "modeled";
  /** Credits (paid runs) saved per month via cache hits. */
  creditsSavedMonthly: number;
  /** Dollar value of cache hits per month (credits * costPerRun). */
  cacheSavingsMonthly: number;
  /** Modeled range of monthly return-cost savings from better fit. */
  projectedReturnSavings: { low: number; mid: number; high: number };
  /** Total estimated net monthly impact: cache savings + modeled return savings. */
  netMonthlyImpact: number;
};

export type ROIInputs = {
  /** Monthly try-on volume. */
  monthlyTryOns: number;
  /** Average order value ($). */
  aov: number;
  /** Return rate as a percent (e.g. 30 means 30%). */
  returnRatePct: number;
  /** Cost per paid try-on run ($). */
  costPerRun: number;
  /** Measured session cache-hit rate (0-1), optional. */
  cacheHitRate?: number | null;
};

/** Modeled cache-hit rate assumption used when fewer than 2 completed runs exist. */
const MODELED_CACHE_HIT_RATE = 0.35;

/** Modeled range of return cost avoided by better fit (5% - 15%). */
const RETURN_SAVINGS_LOW_FACTOR = 0.05;
const RETURN_SAVINGS_HIGH_FACTOR = 0.15;

/**
 * Clamp a value to the [0, 1] range, returning null for non-finite input.
 */
function clampRate(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(1, value));
}

/**
 * Compute the merchant ROI estimate from real telemetry + honest assumptions.
 */
export function calculateROI(inputs: ROIInputs): ROIResult {
  const {
    monthlyTryOns,
    aov,
    returnRatePct,
    costPerRun,
    cacheHitRate,
  } = inputs;

  const tries = Number.isFinite(monthlyTryOns) ? monthlyTryOns : 0;
  const orderValue = Number.isFinite(aov) ? aov : 0;
  const returnRate = Number.isFinite(returnRatePct) ? returnRatePct : 0;
  const cost = Number.isFinite(costPerRun) ? costPerRun : 0;

  const measured = clampRate(cacheHitRate);
  let rate: number;
  let mode: "measured" | "modeled";
  if (measured !== null) {
    rate = measured;
    mode = "measured";
  } else {
    rate = MODELED_CACHE_HIT_RATE;
    mode = "modeled";
  }

  const creditsSavedMonthly = tries * rate;
  const cacheSavingsMonthly = creditsSavedMonthly * cost;

  const returnCostMonthly = tries * orderValue * (returnRate / 100);
  const projectedReturnSavings = {
    low: returnCostMonthly * RETURN_SAVINGS_LOW_FACTOR,
    mid:
      returnCostMonthly *
      ((RETURN_SAVINGS_LOW_FACTOR + RETURN_SAVINGS_HIGH_FACTOR) / 2),
    high: returnCostMonthly * RETURN_SAVINGS_HIGH_FACTOR,
  };

  const netMonthlyImpact = cacheSavingsMonthly + projectedReturnSavings.mid;

  return {
    cacheHitRate: rate,
    cacheHitRateMode: mode,
    creditsSavedMonthly,
    cacheSavingsMonthly,
    projectedReturnSavings,
    netMonthlyImpact,
  };
}

/** Format a dollar amount with no fractional cents when whole. */
export function formatUSD(value: number): string {
  if (!Number.isFinite(value)) {
    return "$0";
  }
  const abs = Math.abs(value);
  const formatted =
    abs >= 1000
      ? Math.round(abs / 1000) + "k"
      : abs === Math.floor(abs)
        ? Math.round(abs).toString()
        : abs.toFixed(2);
  return (value < 0 ? "-$" : "$") + formatted;
}

/** Format a percentage from a 0-1 rate. */
export function formatPct(rate: number): string {
  if (!Number.isFinite(rate)) {
    return "0%";
  }
  return `${Math.round(rate * 100)}%`;
}

/** Format a credits/run count. */
export function formatCredits(value: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  return Math.round(value).toLocaleString();
}
