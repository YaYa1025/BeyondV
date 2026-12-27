export type GraphqlEncoding = 'form' | 'json';
export type GraphqlMethod = 'GET' | 'POST';
export type JsonObject = Record<string, unknown>;

function objectValue(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function parseJsonValue(raw: string | null): unknown {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function normalizeGraphqlBody(
  body: unknown,
): { params: URLSearchParams; encoding: GraphqlEncoding } | null {
  if (body instanceof URLSearchParams) {
    return {params: new URLSearchParams(body), encoding: 'form'};
  }
  if (typeof body !== 'string') return null;
  const trimmed = body.trim();
  if (trimmed.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
    const value = objectValue(parsed);
    if (!value) return null;
    const params = new URLSearchParams();
    let known = false;
    for (const key of ['variables', 'features', 'fieldToggles'] as const) {
      const item = value[key];
      if (typeof item === 'string') {
        params.set(key, item);
        known = true;
      } else if (item && typeof item === 'object') {
        params.set(key, JSON.stringify(item));
        known = true;
      }
    }
    for (const key of ['queryId', 'operationName'] as const) {
      if (typeof value[key] === 'string') {
        params.set(key, value[key]);
        known = true;
      }
    }
    return known ? {params, encoding: 'json'} : null;
  }
  try {
    return {params: new URLSearchParams(body), encoding: 'form'};
  } catch {
    return null;
  }
}

export function buildGraphqlUrl(
  base: string,
  queryId: string,
  operation: string,
  params: URLSearchParams,
  method: GraphqlMethod,
) {
  const endpoint = base.replace(/\/+$/, '') + '/' + queryId + '/' + operation;
  if (method === 'POST') return endpoint;
  const query = params.toString();
  return query ? endpoint + '?' + query : endpoint;
}

export function graphqlRequestPlan(
  base: string,
  queryId: string,
  operation: string,
  params: URLSearchParams,
  variables: JsonObject,
  method: GraphqlMethod = 'GET',
  encoding: GraphqlEncoding = 'form',
): {
  url: string;
  method: GraphqlMethod;
  body?: string;
  contentType?: string;
} {
  const queryParams = new URLSearchParams(params);
  if (method === 'POST' && encoding === 'json') {
    const payload: JsonObject = {
      variables,
      queryId: queryParams.get('queryId') ?? queryId,
      operationName: queryParams.get('operationName') ?? operation,
    };
    if (queryParams.has('features')) payload.features = parseJsonValue(queryParams.get('features'));
    if (queryParams.has('fieldToggles')) payload.fieldToggles = parseJsonValue(queryParams.get('fieldToggles'));
    return {
      url: buildGraphqlUrl(base, queryId, operation, queryParams, 'POST'),
      method: 'POST',
      body: JSON.stringify(payload),
      contentType: 'application/json',
    };
  }
  queryParams.set('variables', JSON.stringify(variables));
  if (method === 'POST') {
    return {
      url: buildGraphqlUrl(base, queryId, operation, queryParams, 'POST'),
      method: 'POST',
      body: queryParams.toString(),
      contentType: 'application/x-www-form-urlencoded;charset=UTF-8',
    };
  }
  return {
    url: buildGraphqlUrl(base, queryId, operation, queryParams, 'GET'),
    method: 'GET',
  };
}
