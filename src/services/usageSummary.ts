export type UsageDay = { data_mb?: number; [key: string]: unknown };

export type UsagePayload = {
  usage_status?: string;
  usage_history?: UsageDay[];
  linked_lines?: string[];
};

export const normalizeUsagePayload = (raw: unknown): UsagePayload => {
  const envelope = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const source = envelope.data && typeof envelope.data === 'object'
    ? envelope.data as Record<string, unknown>
    : envelope;
  return {
    usage_status: typeof source.usage_status === 'string' ? source.usage_status : 'unavailable',
    usage_history: Array.isArray(source.usage_history) ? source.usage_history as UsageDay[] : [],
    linked_lines: Array.isArray(source.linked_lines) ? source.linked_lines as string[] : [],
  };
};

/** Only summarize usage when CVM explicitly marks the carrier history authoritative. */
export const summarizeUsage = (payload: UsagePayload = {}) => {
  const linkedLines = Array.isArray(payload.linked_lines)
    ? payload.linked_lines.filter((line): line is string => typeof line === 'string' && line.trim().length > 0)
    : [];
  const history = Array.isArray(payload.usage_history) ? payload.usage_history : [];
  if (payload.usage_status !== 'available') {
    return {
      linkedLineCount: payload.usage_status === 'unavailable' ? null : linkedLines.length,
      averageDataGb: null,
      dailyUsage: [] as UsageDay[],
    };
  }

  const dailyUsage = history.filter((day) =>
    typeof day?.data_mb === 'number' && Number.isFinite(day.data_mb) && day.data_mb >= 0,
  );
  if (dailyUsage.length === 0) {
    return { linkedLineCount: linkedLines.length, averageDataGb: null, dailyUsage: [] as UsageDay[] };
  }

  const totalMb = dailyUsage.reduce((total, day) => total + Number(day.data_mb), 0);
  return {
    linkedLineCount: linkedLines.length,
    averageDataGb: (totalMb / 1024 / dailyUsage.length).toFixed(1),
    dailyUsage,
  };
};
