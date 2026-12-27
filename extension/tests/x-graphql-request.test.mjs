import test from 'node:test';
import assert from 'node:assert/strict';

import {
  graphqlRequestPlan,
  normalizeGraphqlBody,
} from '../lib/x-graphql-request.ts';

test('GraphQL GET 请求把变量和兼容参数放入查询串', () => {
  const params = new URLSearchParams({
    features: JSON.stringify({responsive_web_graphql_timeline_navigation_enabled: true}),
    fieldToggles: JSON.stringify({withArticleRichContentState: false}),
  });
  const plan = graphqlRequestPlan(
    '/i/api/graphql',
    'query-1',
    'HomeTimeline',
    params,
    {count: 20},
    'GET',
  );
  const url = new URL(plan.url, 'https://x.com');
  assert.equal(plan.method, 'GET');
  assert.equal(plan.body, undefined);
  assert.equal(url.pathname, '/i/api/graphql/query-1/HomeTimeline');
  assert.deepEqual(JSON.parse(url.searchParams.get('variables')), {count: 20});
  assert.equal(
    JSON.parse(url.searchParams.get('features')).responsive_web_graphql_timeline_navigation_enabled,
    true,
  );
  assert.equal(JSON.parse(url.searchParams.get('fieldToggles')).withArticleRichContentState, false);
});

test('GraphQL 表单 POST 与 JSON POST 都保留完整请求格式', () => {
  const params = new URLSearchParams({
    features: JSON.stringify({a: true}),
    fieldToggles: JSON.stringify({b: false}),
    queryId: 'observed-query',
    operationName: 'SearchTimeline',
  });
  const form = graphqlRequestPlan(
    'https://api.x.com/graphql',
    'fallback-query',
    'SearchTimeline',
    params,
    {rawQuery: 'from:test', count: 20},
    'POST',
    'form',
  );
  assert.equal(form.url, 'https://api.x.com/graphql/fallback-query/SearchTimeline');
  assert.equal(form.contentType, 'application/x-www-form-urlencoded;charset=UTF-8');
  const formBody = new URLSearchParams(form.body);
  assert.equal(formBody.get('queryId'), 'observed-query');
  assert.equal(formBody.get('operationName'), 'SearchTimeline');
  assert.deepEqual(JSON.parse(formBody.get('variables')), {rawQuery: 'from:test', count: 20});
  assert.deepEqual(JSON.parse(formBody.get('features')), {a: true});
  assert.deepEqual(JSON.parse(formBody.get('fieldToggles')), {b: false});

  const json = graphqlRequestPlan(
    'https://api.x.com/graphql',
    'fallback-query',
    'SearchTimeline',
    params,
    {rawQuery: 'from:test', count: 20},
    'POST',
    'json',
  );
  assert.equal(json.contentType, 'application/json');
  assert.deepEqual(JSON.parse(json.body), {
    variables: {rawQuery: 'from:test', count: 20},
    queryId: 'observed-query',
    operationName: 'SearchTimeline',
    features: {a: true},
    fieldToggles: {b: false},
  });
});

test('观察 JSON 与表单请求体时保留变量、特性开关和查询编号', () => {
  const json = normalizeGraphqlBody(JSON.stringify({
    variables: {screenName: 'alice'},
    features: {a: 1},
    fieldToggles: {b: 2},
    queryId: 'qid',
    operationName: 'UserByScreenName',
  }));
  assert.equal(json.encoding, 'json');
  assert.deepEqual(JSON.parse(json.params.get('variables')), {screenName: 'alice'});
  assert.deepEqual(JSON.parse(json.params.get('features')), {a: 1});
  assert.deepEqual(JSON.parse(json.params.get('fieldToggles')), {b: 2});
  assert.equal(json.params.get('queryId'), 'qid');
  assert.equal(json.params.get('operationName'), 'UserByScreenName');

  const form = normalizeGraphqlBody('variables=%7B%22count%22%3A20%7D&features=%7B%7D');
  assert.equal(form.encoding, 'form');
  assert.deepEqual(JSON.parse(form.params.get('variables')), {count: 20});
  assert.equal(normalizeGraphqlBody('{broken'), null);
  assert.equal(normalizeGraphqlBody({unexpected: true}), null);
});
