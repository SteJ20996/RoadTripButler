// What the parts of the server have in common: worker.js, trips.js and routes.js.
export const minute = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
export const answer = (status, body = null, headers = {}) => new Response(body && JSON.stringify(body), { status, headers: { ...(body && { 'content-type': 'application/json' }), ...headers } });
// Text only: line breaks stay, other control characters go.
export const line = (x, most) => typeof x === 'string' ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, most) : '';
// What a page of the site sends, as { r }, or { no: the answer } when it is not taken. Another site's page cannot send in a visitor's name.
export async function take(request, url, most) {
  if (request.method !== 'POST') return { no: answer(405, null, { allow: 'POST' }) };
  if (request.headers.get('origin') !== url.origin || !/^application\/json\b/.test(request.headers.get('content-type'))) return { no: answer(403) };
  if (+request.headers.get('content-length') > most) return { no: answer(413) };
  const body = await request.text();
  if (body.length > most) return { no: answer(413) };
  try {
    const r = JSON.parse(body);
    if (r && typeof r === 'object') return { r };
  } catch { /* no JSON at all */ }
  return { no: answer(400) };
}
// The address of the sender only counts how many came within a minute. It is not kept.
export const tooMany = async (request, env, kind) => !!env.LIMIT && !(await env.LIMIT.limit({ key: `${kind} ${request.headers.get('cf-connecting-ip') || ''}` })).success;
// Asks the database, and once more with a new table when there was none: the first of its kind ever.
export const withTable = (env, table, ask) => ask().catch(async e => {
  if (!/no such table/.test(e.message)) throw e;
  await env.DB.prepare(table).run();
  return ask();
});
