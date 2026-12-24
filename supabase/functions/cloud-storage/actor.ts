// The API gateway and PostgREST verify the bearer token. The JWT payload here
// only narrows the query. Identity comes from the single row visible under
// own_profile AND active_session (including revocation, MFA and device checks).
export async function storageActor(url: string, anonKey: string, token: string) {
  const parts = token.split(".");
  if (parts.length !== 3) throw Error("Denied");
  const claims = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
  if (claims.role !== "authenticated" || !claims.session_id ||
      typeof claims.sub !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(claims.sub))
    throw Error("Denied");

  const profile = new URL("/rest/v1/cloud_profiles", url);
  profile.searchParams.set("select", "user_id");
  profile.searchParams.set("user_id", "eq." + claims.sub);
  const response = await fetch(profile, {
    headers: {
      apikey: anonKey,
      Authorization: "Bearer " + token,
      Accept: "application/vnd.pgrst.object+json",
      "Cache-Control": "no-store",
    },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status !== 200) {
    await response.body?.cancel();
    throw Error("Denied");
  }
  const row = await response.json();
  if (row?.user_id !== claims.sub) throw Error("Denied");
  return row.user_id as string;
}
