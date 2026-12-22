// What a provider is sent: a text, or a stream that writes the reference images into one (cloud/request-body.mjs).
export const sentText = async init => typeof init?.body === 'string' ? init.body : init?.body ? new Response(init.body).text() : undefined;
export const sentJson = async init => { const text = await sentText(init); return text && JSON.parse(text); };
