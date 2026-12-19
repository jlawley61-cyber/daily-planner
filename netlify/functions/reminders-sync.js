const { handler } = require('./reminders-sync.cjs');

exports.default = async (request) => {
  const event = {
    rawUrl: request.url,
    httpMethod: request.method,
    headers: Object.fromEntries(request.headers),
    body: request.method === 'PUT' ? await request.text() : ''
  };
  const result = await handler(event);
  return new Response(result.body, { status: result.statusCode, headers: result.headers });
};
