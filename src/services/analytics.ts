import { platformStorage } from './storage';
import { getExperimentAssignments } from './experiments';
import axios from 'axios';
import { runtimeConfig } from '../config/runtime';
import { getHealthSnapshot } from './health';
import { getStoredAuthTokens } from './session';

export interface AnalyticsContext {
  screen?: string;
  placement?: string;
  source?: string;
}

export interface AnalyticsEvent {
  event_name: string;
  event_time: string;
  user_id: string;
  device_id: string;
  session_id: string;
  screen: string;
  context: Record<string, any>;
  properties: Record<string, any>;
  experiment_assignments: Record<string, string>;
}

const ANALYTICS_QUEUE_KEY = 'analytics_queue_v1';
const ANALYTICS_EXPORT_TS_KEY = 'analytics_last_export_ts';
const ANALYTICS_UPLOAD_TS_KEY = 'analytics_last_upload_ts';
const ANALYTICS_UPLOAD_ERR_KEY = 'analytics_last_upload_error';
const ANALYTICS_UPLOAD_SUCCESS_COUNT_KEY = 'analytics_upload_success_count';
const ANALYTICS_UPLOAD_FAILURE_COUNT_KEY = 'analytics_upload_failure_count';
const ANALYTICS_UPLOAD_ATTEMPT_COUNT_KEY = 'analytics_upload_attempt_count';
const ANALYTICS_QUEUE_DROP_COUNT_KEY = 'analytics_queue_drop_count';
const ANALYTICS_UPLOAD_RETRY_STREAK_KEY = 'analytics_upload_retry_streak';
const DEVICE_ID_KEY = 'analytics_device_id';
const QUEUE_LIMIT = 1000;
const BATCH_SIZE = 100;

let sessionId = `session-${Date.now().toString(36)}`;
let identity = 'anonymous';
let cachedDeviceId = '';
let trackedImpressions = new Set<string>();
let cachedAssignments: Record<string, string> = {};

const BLOCKED_ANALYTICS_KEYS = new Set([
  'accesskey', 'access_token', 'accesstoken', 'apikey', 'authorization', 'auth',
  'cardnumber', 'clientsecret', 'credential', 'credentials', 'cvv', 'pan',
  'password', 'pin', 'privatekey', 'refreshtoken', 'secret', 'secretkey', 'sessiontoken', 'token',
]);

const redactNestedValue = (value: any, ancestors: WeakSet<object>): any => {
  if (value == null || typeof value !== 'object') return value;
  if (ancestors.has(value)) return '[Circular]';

  ancestors.add(value);
  if (Array.isArray(value)) {
    const redacted = value.map((item) => redactNestedValue(item, ancestors));
    ancestors.delete(value);
    return redacted;
  }

  const redacted: Record<string, any> = {};
  Object.entries(value).forEach(([key, nestedValue]) => {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!BLOCKED_ANALYTICS_KEYS.has(normalizedKey)) {
      redacted[key] = redactNestedValue(nestedValue, ancestors);
    }
  });
  ancestors.delete(value);
  return redacted;
};

export const redactProperties = (properties: Record<string, any>) =>
  redactNestedValue(properties || {}, new WeakSet<object>());

const sanitizeQueue = (events: any[]): AnalyticsEvent[] => events
  .filter((event) => event && typeof event === 'object' && !Array.isArray(event))
  .map((event) => redactProperties(event) as AnalyticsEvent);

const safeParseQueue = async (): Promise<AnalyticsEvent[]> => {
  try {
    const raw = await platformStorage.getItemAsync(ANALYTICS_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const sanitized = sanitizeQueue(parsed);
    if (JSON.stringify(parsed) !== JSON.stringify(sanitized)) {
      await persistQueue(sanitized);
    }
    return sanitized;
  } catch (_error) {
    return [];
  }
};

const persistQueue = async (queue: AnalyticsEvent[]) => {
  const sanitized = sanitizeQueue(queue);
  const trimmed = sanitized.slice(-QUEUE_LIMIT);
  if (queue.length > QUEUE_LIMIT) {
    const dropped = queue.length - QUEUE_LIMIT;
    const priorDropped = Number((await platformStorage.getItemAsync(ANALYTICS_QUEUE_DROP_COUNT_KEY)) || '0');
    await platformStorage.setItemAsync(ANALYTICS_QUEUE_DROP_COUNT_KEY, String(priorDropped + dropped));
  }
  await platformStorage.setItemAsync(ANALYTICS_QUEUE_KEY, JSON.stringify(trimmed));
};

const getDeviceId = async () => {
  if (cachedDeviceId) return cachedDeviceId;
  const existing = await platformStorage.getItemAsync(DEVICE_ID_KEY);
  if (existing) {
    cachedDeviceId = existing;
    return existing;
  }
  const generated = `device-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  cachedDeviceId = generated;
  await platformStorage.setItemAsync(DEVICE_ID_KEY, generated);
  return generated;
};

const resolveAssignments = async () => {
  if (Object.keys(cachedAssignments).length > 0) return cachedAssignments;
  const seed = identity || (await getDeviceId());
  cachedAssignments = await getExperimentAssignments(seed);
  return cachedAssignments;
};

export const getAssignments = async () => resolveAssignments();

export const setAnalyticsIdentity = async (userId?: string | null) => {
  const nextIdentity = userId && userId.trim().length > 0 ? userId : 'anonymous';
  if (nextIdentity !== identity) {
    // Never send offline events from one signed-in identity under another identity's token.
    await platformStorage.deleteItemAsync(ANALYTICS_QUEUE_KEY);
    sessionId = `session-${Date.now().toString(36)}`;
    trackedImpressions = new Set<string>();
  }
  identity = nextIdentity;
  cachedAssignments = {};
};

export const getAnalyticsIdentity = () => identity;

export const getSessionId = () => sessionId;

export const shouldTrackImpression = (itemId: string | number, placement: string) => {
  const key = `${sessionId}:${placement}:${itemId}`;
  if (trackedImpressions.has(key)) {
    return false;
  }
  trackedImpressions.add(key);
  return true;
};

export const track = async (
  eventName: string,
  properties: Record<string, any> = {},
  context: AnalyticsContext = {},
) => {
  const queue = await safeParseQueue();
  const assignments = await resolveAssignments();
  const event: AnalyticsEvent = {
    event_name: eventName,
    event_time: new Date().toISOString(),
    // The backend replaces this marker with the authenticated JWT subject.
    user_id: 'client',
    device_id: await getDeviceId(),
    session_id: sessionId,
    screen: context.screen || 'unknown',
    context: redactProperties(context),
    properties: redactProperties(properties),
    experiment_assignments: assignments,
  };
  queue.push(event);
  await persistQueue(queue);
  if (runtimeConfig.flags.analyticsUploadEnabled && queue.length % 20 === 0) {
    flushToBackend();
  }
  return event;
};

export const flushLocal = async () => {
  const queue = await safeParseQueue();
  await persistQueue(queue);
  return { queue_depth: queue.length };
};

const analyticsEndpoint = () => {
  const base = runtimeConfig.apiUrl.replace(/\/+$/, '');
  return `${base}/api/v1/mobile/v1/analytics/events`;
};

export const flushToBackend = async () => {
  if (!runtimeConfig.flags.analyticsUploadEnabled) {
    return flushLocal();
  }

  const queue = await safeParseQueue();
  if (queue.length === 0) {
    return { uploaded: 0, queue_depth: 0 };
  }
  const { accessToken } = await getStoredAuthTokens();
  if (!accessToken) {
    return { uploaded: 0, queue_depth: queue.length };
  }
  const attemptCount = Number((await platformStorage.getItemAsync(ANALYTICS_UPLOAD_ATTEMPT_COUNT_KEY)) || '0');
  await platformStorage.setItemAsync(ANALYTICS_UPLOAD_ATTEMPT_COUNT_KEY, String(attemptCount + 1));

  let uploaded = 0;
  const remaining = [...queue];
  try {
    while (remaining.length > 0) {
      const chunk = remaining.slice(0, BATCH_SIZE);
      const response = await axios.post(analyticsEndpoint(), { events: chunk }, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const accepted = Number(response?.data?.accepted || 0);
      const duplicates = Number(response?.data?.duplicates || 0);
      const consumed = Math.min(chunk.length, accepted + duplicates);
      if (consumed <= 0) {
        break;
      }
      uploaded += consumed;
      remaining.splice(0, consumed);
    }
    await persistQueue(remaining);
    await platformStorage.setItemAsync(ANALYTICS_UPLOAD_TS_KEY, new Date().toISOString());
    await platformStorage.deleteItemAsync(ANALYTICS_UPLOAD_ERR_KEY);
    await platformStorage.setItemAsync(ANALYTICS_UPLOAD_RETRY_STREAK_KEY, '0');
    const successCount = Number((await platformStorage.getItemAsync(ANALYTICS_UPLOAD_SUCCESS_COUNT_KEY)) || '0');
    await platformStorage.setItemAsync(ANALYTICS_UPLOAD_SUCCESS_COUNT_KEY, String(successCount + 1));
    return { uploaded, queue_depth: remaining.length };
  } catch (error: any) {
    const failureCount = Number((await platformStorage.getItemAsync(ANALYTICS_UPLOAD_FAILURE_COUNT_KEY)) || '0');
    const retryStreak = Number((await platformStorage.getItemAsync(ANALYTICS_UPLOAD_RETRY_STREAK_KEY)) || '0');
    await platformStorage.setItemAsync(ANALYTICS_UPLOAD_FAILURE_COUNT_KEY, String(failureCount + 1));
    await platformStorage.setItemAsync(ANALYTICS_UPLOAD_RETRY_STREAK_KEY, String(retryStreak + 1));
    await platformStorage.setItemAsync(
      ANALYTICS_UPLOAD_ERR_KEY,
      String(error?.response?.status || error?.message || 'upload_failed'),
    );
    return { uploaded, queue_depth: queue.length };
  }
};

export const exportEvents = async () => {
  const queue = sanitizeQueue(await safeParseQueue());
  const payload = JSON.stringify(queue, null, 2);
  await platformStorage.setItemAsync(ANALYTICS_EXPORT_TS_KEY, new Date().toISOString());
  return payload;
};

export const getAnalyticsDiagnostics = async () => {
  const queue = await safeParseQueue();
  const counts: Record<string, number> = {};
  queue.forEach((event) => {
    counts[event.event_name] = (counts[event.event_name] || 0) + 1;
  });
  const top_event_counts = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }));

  const impressions = counts.offer_impression || 0;
  const clicks = counts.offer_click || 0;
  const starts = counts.redeem_start || 0;
  const success = counts.redeem_success || 0;
  const failed = counts.redeem_fail || 0;

  const ratio = (num: number, den: number) => (den > 0 ? Number((num / den).toFixed(4)) : 0);

  const lastUploadTs = await platformStorage.getItemAsync(ANALYTICS_UPLOAD_TS_KEY);
  const uploadRetryStreak = Number((await platformStorage.getItemAsync(ANALYTICS_UPLOAD_RETRY_STREAK_KEY)) || '0');
  const syncAgeSeconds = lastUploadTs ? Math.max(0, Math.round((Date.now() - Date.parse(lastUploadTs)) / 1000)) : null;
  const queuePressure = queue.length >= 800 ? 'high' : queue.length >= 400 ? 'medium' : 'low';

  return {
    queue_depth: queue.length,
    last_export_ts: await platformStorage.getItemAsync(ANALYTICS_EXPORT_TS_KEY),
    last_upload_ts: lastUploadTs,
    last_upload_error: await platformStorage.getItemAsync(ANALYTICS_UPLOAD_ERR_KEY),
    upload_attempt_count: Number((await platformStorage.getItemAsync(ANALYTICS_UPLOAD_ATTEMPT_COUNT_KEY)) || '0'),
    upload_success_count: Number((await platformStorage.getItemAsync(ANALYTICS_UPLOAD_SUCCESS_COUNT_KEY)) || '0'),
    upload_failure_count: Number((await platformStorage.getItemAsync(ANALYTICS_UPLOAD_FAILURE_COUNT_KEY)) || '0'),
    retry_streak: uploadRetryStreak,
    sync_age_seconds: syncAgeSeconds,
    queue_pressure: queuePressure,
    kill_switch_state: {
      analytics_upload_enabled: runtimeConfig.flags.analyticsUploadEnabled,
      experiments_enabled: runtimeConfig.flags.experimentsEnabled,
      wallet_high_risk_actions_enabled: runtimeConfig.flags.walletHighRiskActionsEnabled,
    },
    health: await getHealthSnapshot(),
    queue_drop_count: Number((await platformStorage.getItemAsync(ANALYTICS_QUEUE_DROP_COUNT_KEY)) || '0'),
    top_event_counts,
    assignments: await resolveAssignments(),
    funnel_metrics: {
      impressions,
      clicks,
      redeem_starts: starts,
      redeem_success: success,
      redeem_fail: failed,
      click_through_rate: ratio(clicks, impressions),
      redeem_start_rate: ratio(starts, clicks),
      redeem_completion_rate: ratio(success, starts),
      redeem_fail_rate: ratio(failed, starts),
    },
  };
};
