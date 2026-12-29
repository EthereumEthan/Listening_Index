import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { loadTs } from "./helpers/load-ts";
import { createSessionToken } from "../src/lib/admin-auth";
import { localHistory, unseal } from "../src/lib/private-history";
import { parseHistoryRecords } from "../src/lib/history-parser";
import { privatePlay } from "../src/lib/private-play";

const play = {trackId:"a".repeat(22), trackName:"Confidential title",artistName:"Private artist",playedAt:"2025-03-01T12:00:00Z"};
test("1,000 private Spotify request combinations",async t => {
  const old = {...process.env};
  const folder = mkdtempSync(join(tmpdir(),"li-auth-"));
  t.after(() => {process.env = old; rmSync(folder,{recursive:true,force:true});});
  Object.assign(process.env,{NODE_ENV:"test",ADMIN_PASSWORD:"fake-password",PRIVATE_SPOTIFY_LOCAL:"true",
    TOKEN_ENCRYPTION_KEY:randomBytes(32).toString("base64")});
  let calls = 0;
  const {POST} = loadTs("src/app/api/owner/private-history/route.ts", {
    "@/lib/local-spotify": {
      liveTrack: async () => { calls++; return null; },
      recentPlays: async () => { calls++; return []; },
    },
    "@/lib/private-history": {
      localHistory: (rows:unknown[]) => { calls++; return localHistory(rows,folder); },
    },
  });
  const valid = createSessionToken();
  const origin = "http://127.0.0.1:8888";
  let count = 0;
  for (const action of ["read","live","sync","import","unknown"])
  for (const auth of ["cookie","bearer","missing","invalid-cookie","invalid-bearer"])
  for (const source of [origin,"https://example.org","null","http://127.0.0.1:3000",""])
  for (const site of ["same-origin","cross-site","same-site",""])
  for (const type of ["application/json","text/plain"]) {
    const headers = new Headers({host:"127.0.0.1:8888","content-type":type});
    if (source) headers.set("origin",source);
    if (site) headers.set("sec-fetch-site",site);
    if (auth.endsWith("cookie")) headers.set("cookie","admin_session="+(auth==="cookie"?valid:"invalid"));
    if (auth.endsWith("bearer")) headers.set("authorization","Bearer "+(auth==="bearer"?valid:"invalid"));
    const before = calls;
    const res = await POST(new NextRequest(origin+"/api/owner/private-history",{
      method:"POST",headers,body:JSON.stringify({action,plays:[{...play,ip_addr:"sensitive"}]})
    }));
    const expected = source!==origin || (site && site!=="same-origin") || type!=="application/json" ? 403 :
      auth!=="cookie" && auth!=="bearer" ? 401 : action==="unknown" ? 400 : 200;
    assert.equal(res.status,expected,[action,auth,source,site,type].join(" "));
    assert.equal(res.headers.get("cache-control"),"private, no-store");
    const text = await res.text();
    assert.doesNotMatch(text,/sensitive|fixture|access_token/);
    if (expected!==200) {
      assert.equal(calls,before);
      assert.ok(!text.includes(play.trackName));
    }
    count++;
  }
  assert.equal(count,1000);
});

test("history imports minimize data, deduplicate, and fail closed with a changed key",t => {
  const old = {...process.env};
  const dir = mkdtempSync(join(tmpdir(),"li-store-"));
  t.after(() => {process.env=old; rmSync(dir,{recursive:true,force:true});});
  process.env.TOKEN_ENCRYPTION_KEY=randomBytes(32).toString("base64");
  const [imported] = parseHistoryRecords([{ts:play.playedAt,ms_played:42000,ip_addr:"sensitive",
    spotify_track_uri:"spotify:track:"+play.trackId,master_metadata_track_name:play.trackName,
    master_metadata_album_artist_name:play.artistName,master_metadata_album_album_name:"hidden album"}]);
  assert.deepEqual(privatePlay(imported),play);
  assert.equal(localHistory([imported],dir).added,1);
  assert.equal(localHistory([play],dir).added,0);
  const file = join(dir,"history.bin");
  const raw = readFileSync(file);
  assert.ok(!raw.includes(play.trackName));
  assert.deepEqual(unseal(raw),[play]);
  assert.throws(()=>localHistory([{...play,trackId:"bad"}],dir));
  process.env.TOKEN_ENCRYPTION_KEY=randomBytes(32).toString("base64");
  assert.throws(()=>localHistory([play],dir));
  assert.deepEqual(readFileSync(file),raw);
});
