// Foto de perfil privada en Supabase Storage. No toca metadatos financieros.
(() => {
  const BUCKET = "avatars";
  const MAX_BYTES = 200 * 1024;
  let loadedUser = null, signedUrl = null;
  async function clientUser(client) {
    const {data,error}=await client.auth.getUser();
    if(error) throw error;
    if(!data.user) throw Error("Tu sesión ya no está activa.");
    return data.user;
  }
  async function ensureLoaded(client) {
    const user=await clientUser(client);
    if(loadedUser===user.id) return signedUrl;
    loadedUser=user.id; signedUrl=null;
    const {data,error}=await client.storage.from(BUCKET).createSignedUrl(user.id+"/avatar.jpg",3600);
    if(error && !/not found|Object not found|Bucket not found/i.test(error.message||"")) throw error;
    signedUrl=data?.signedUrl||null;
    return signedUrl;
  }
  async function processImage(file) {
    if(!file || !/^image\/(jpeg|png|webp)$/i.test(file.type)) throw Error("Selecciona una imagen JPG, PNG o WebP.");
    if(file.size>8*1024*1024) throw Error("La imagen original debe pesar menos de 8 MB.");
    const bitmap=await createImageBitmap(file);
    try {
      const side=Math.min(bitmap.width,bitmap.height), sx=(bitmap.width-side)/2, sy=(bitmap.height-side)/2;
      const canvas=document.createElement("canvas"); canvas.width=256; canvas.height=256;
      canvas.getContext("2d").drawImage(bitmap,sx,sy,side,side,0,0,256,256);
      let quality=.86, blob;
      do { blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",quality)); quality-=.08; }
      while(blob && blob.size>MAX_BYTES && quality>=.46);
      if(!blob || blob.size>MAX_BYTES) throw Error("No fue posible comprimir la imagen por debajo de 200 KB.");
      return blob;
    } finally { bitmap.close?.(); }
  }
  async function upload(client,file) {
    const user=await clientUser(client), blob=await processImage(file), path=user.id+"/avatar.jpg";
    const {error}=await client.storage.from(BUCKET).upload(path,blob,{contentType:"image/jpeg",upsert:true,cacheControl:"3600"});
    if(error) throw error;
    loadedUser=null;
    return ensureLoaded(client);
  }
  async function remove(client) {
    const user=await clientUser(client);
    const {error}=await client.storage.from(BUCKET).remove([user.id+"/avatar.jpg"]);
    if(error) throw error;
    loadedUser=user.id; signedUrl=null; return null;
  }
  function reset(){loadedUser=null;signedUrl=null;}
  window.ProfileAvatar={ensureLoaded,upload,remove,reset,get cachedUrl(){return signedUrl;}};
})();