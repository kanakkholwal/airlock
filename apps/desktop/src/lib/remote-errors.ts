/**
 * Workers AI files some models under "Text Generation" that take a different input (for example
 * `model` and `fields`), and answers a chat request with "Bad input: required properties". That
 * means the model is not a chat model, not that the request was wrong.
 */
export const rejectsChat = (message: string) => /bad input/i.test(message) && /required propert/i.test(message);
