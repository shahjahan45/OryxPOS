import { api } from "@/server/request";
export const GET = api({ allowMustChange: true }, async ({ ctx }) => {
  const { sessionId: _s, ...user } = ctx.user;
  return user;
});
