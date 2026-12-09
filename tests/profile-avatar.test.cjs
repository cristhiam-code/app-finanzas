const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../js/features/profile-avatar.js"),"utf8");
const migration=fs.readFileSync(path.join(__dirname,"../supabase/migrations/20261209120000_profile_avatars_storage.sql"),"utf8");
test("avatar uses private bucket and fixed per-user object key",()=>{assert.match(source,/const BUCKET = "avatars"/);assert.match(source,/user\.id\+"\/avatar\.jpg"/);assert.match(migration,/public=false/);});
test("image is normalized to 256 square JPEG and constrained to 200 KB",()=>{assert.match(source,/canvas\.width=256; canvas\.height=256/);assert.match(source,/MAX_BYTES = 200 \* 1024/);assert.match(source,/image\/jpeg/);});
test("storage policies scope access to authenticated user's folder",()=>{for(const operation of ["select","insert","update","delete"])assert.match(migration,new RegExp("avatar_"+operation+"_own"));assert.match(migration,/auth\.uid\(\)::text/);});
test("profile avatar does not modify auth metadata or finance records",()=>{assert.doesNotMatch(source,/updateUser|app_data|Finance\./);});
