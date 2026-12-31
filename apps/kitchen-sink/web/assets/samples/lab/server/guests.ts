import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (request: Request, { sql }: ScriptContext) => {
  if (new URL(request.url).pathname !== "/api/guests") return new Response(null, { status: 404 });
  await sql("create table if not exists guests (name)");
  if (request.method === "POST") {
    await sql`insert into guests values (${String((await request.formData()).get("name"))})`;
    return new Response(null, { status: 303, headers: { location: "/guests.html" } });
  }
  return Response.json(await sql("select name from guests"));
};
