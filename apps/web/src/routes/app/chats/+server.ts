// The list lives in the sidebar, so the bare /app/chats address goes home.
export const GET = () => new Response(null, { status: 303, headers: { location: "/app" } });
