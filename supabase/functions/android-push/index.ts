import { GoogleAuth } from "npm:google-auth-library@9.15.1";

// A signed-in app never holds the webhook credential or Firebase service account.
Deno.serve(async req => {
  const secret = Deno.env.get("APK_WEBHOOK_SECRET");
  if (req.method !== "POST" || !secret || req.headers.get("x-release-secret") !== secret)
    return new Response(null,{status:403});
  try {
    const {type,table,schema,record} = await req.json();
    if(type!=="INSERT" || table!=="android_releases" || schema!=="android_private" || !record?.code)
      return new Response(null,{status:400});
    const credentials = JSON.parse(Deno.env.get("APK_FIREBASE_ACCOUNT")!);
    const auth = new GoogleAuth({credentials,scopes:["https://www.googleapis.com/auth/firebase.messaging"]});
    const client = await auth.getClient();
    await client.request({
      method:"POST",timeout:15000,
      url:"https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(credentials.project_id)+"/messages:send",
      data:{message:{topic:record.manifest.channel==="beta"?"pc-beta":"pc-stable",
        data:{event:"release"},android:{priority:"normal",ttl:"86400s"}}}
    });
    return new Response(null,{status:204});
  } catch { return new Response(null,{status:502}); }
});
