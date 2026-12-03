'use strict';
window.HuellitasAdopciones = (() => {
  const byId = id => document.getElementById(id);
  const form = byId('ad-form');
  const list = byId('ad-list');
  const pageSize = 8;
  let client, account, revision = 0, offset = 0, submission, sending = false;
  let active = location.hash === '#adopciones';

  function say(message) { byId('ad-status').textContent = message; }
  function node(tag, value, className) {
    const item = document.createElement(tag);
    if (value) item.textContent = value;
    if (className) item.className = className;
    return item;
  }
  function tabs(open) {
    active = open;
    byId('cartilla-content').hidden = open;
    byId('adopciones').hidden = !open;
    byId('open-cartilla').setAttribute('aria-pressed', String(!open));
    byId('open-adopciones').setAttribute('aria-pressed', String(open));
    if (open && account) refresh();
  }
  function clear() {
    revision++;
    account = null;
    list.replaceChildren();
    say('');
    form.reset();
    form.hidden = true;
    byId('ad-filter').value = '';
    byId('ad-own').checked = false;
    byId('ad-more').hidden = true;
    submission = null;
  }
  function session(connection, user) {
    client = connection;
    if (account?.id === user?.id) return;
    account = user;
    tabs(active);
  }
  function picture(encoded, name) {
    const canvas = node('canvas');
    canvas.width = canvas.height = 128;
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label','Foto de ' + name);
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(128,128);
    const bytes = atob(encoded);
    for (let i = 0, j = 0; i < pixels.data.length; i += 4, j += 3) {
      pixels.data[i] = bytes.charCodeAt(j);
      pixels.data[i+1] = bytes.charCodeAt(j+1);
      pixels.data[i+2] = bytes.charCodeAt(j+2);
      pixels.data[i+3] = 255;
    }
    ctx.putImageData(pixels,0,0);
    return canvas;
  }
  function card(ad) {
    const item = node('article', '', 'ad-card');
    if (ad.miniatura) item.append(picture(ad.miniatura,ad.nombre));
    item.append(node('h3',ad.nombre),node('small',ad.especie + ' · ' + ad.zona),node('p',ad.descripcion));
    const contact = node('details');
    contact.append(node('summary','Ver contacto'),node('p',ad.contacto));
    item.append(contact);
    if (ad.autor === account.id) {
      const remove = node('button','Retirar anuncio','secondary');
      remove.type = 'button';
      remove.onclick = async () => {
        if (!window.confirm('¿Retirar el anuncio de ' + ad.nombre + '?')) return;
        const owner = account.id;
        remove.disabled = true;
        try {
          const res = await client.from('huellitas_adopciones').delete().eq('id',ad.id).eq('autor',owner).select('id');
          if (account?.id !== owner) return;
          if (res.error) throw res.error;
          await refresh();
          say(res.data.length ? 'Anuncio retirado.' : 'El anuncio ya estaba retirado.');
        } catch { if (account?.id === owner) say('No se pudo retirar el anuncio. Intenta de nuevo.'); }
        finally { remove.disabled = false; }
      };
      item.append(remove);
    }
    return item;
  }
  async function refresh(more = false) {
    if (!account) return;
    const ticket = ++revision;
    if (!more) { offset = 0; list.replaceChildren(); }
    const start = offset;
    const next = byId('ad-more');
    next.disabled = true;
    next.hidden = !more;
    say('Cargando anuncios…');
    try {
      let query = client.from('huellitas_adopciones').select('id,autor,nombre,especie,zona,descripcion,contacto,miniatura').order('creado',{ascending:false}).order('id',{ascending:false});
      const filter = byId('ad-filter').value;
      if (filter) query = query.eq('especie',filter);
      if (byId('ad-own').checked) query = query.eq('autor',account.id);
      const {data,error} = await query.range(start,start+pageSize);
      if (ticket !== revision) return;
      if (error) throw error;
      const visible = data.slice(0,pageSize);
      list.append(...visible.map(card));
      offset += visible.length;
      next.hidden = data.length <= pageSize;
      say('');
      if (offset === 0) list.append(node('p','Todavía no hay anuncios con esta selección.','ad-empty'));
    } catch {
      if (ticket === revision) { say('No se pudieron cargar los anuncios. Puedes volver a intentarlo.'); next.hidden = false; }
    } finally { if (ticket === revision) next.disabled = false; }
  }
  async function thumbnail(file) {
    if (!file || !file.size) return null;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 5*1024*1024)
      throw new Error('Elige una foto JPG, PNG o WebP de hasta 5 MB.');
    let image;
    try { image = await createImageBitmap(file); } catch { throw new Error('No pudimos leer la imagen. Prueba con otra foto.'); }
    try {
      const size = Math.min(image.width,image.height);
      const canvas = node('canvas'); canvas.width = canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,128,128);
      ctx.drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,128,128);
      const pixels = ctx.getImageData(0,0,128,128).data;
      let rgb = '';
      for (let i=0;i<pixels.length;i+=4) rgb += String.fromCharCode(pixels[i],pixels[i+1],pixels[i+2]);
      return btoa(rgb);
    } finally { image.close(); }
  }
  byId('open-cartilla').onclick = () => tabs(false);
  byId('open-adopciones').onclick = () => tabs(true);
  byId('ad-own').onchange = byId('ad-filter').onchange = () => refresh();
  byId('ad-more').onclick = () => refresh(true);
  byId('new-ad').onclick = () => { form.hidden = false; form.elements.nombre.focus(); };
  byId('cancel-ad').onclick = () => { form.hidden = true; form.reset(); submission = null; byId('new-ad').focus(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!account || sending) return;
    const owner = account.id;
    const button = form.querySelector('[type=submit]');
    const cancel = byId('cancel-ad');
    sending = button.disabled = cancel.disabled = true;
    submission ||= crypto.randomUUID();
    const values = new FormData(form);
    try {
      const photo = await thumbnail(values.get('foto'));
      if (account?.id !== owner) return;
      const {error} = await client.rpc('huellitas_publicar_adopcion',{
        p_id:submission,p_nombre:values.get('nombre'),p_especie:values.get('especie'),
        p_zona:values.get('zona'),p_descripcion:values.get('descripcion'),p_contacto:values.get('contacto'),p_miniatura:photo
      });
      if (account?.id !== owner) return;
      if (error) {
        if (error.message === 'limite_anuncios') throw new Error('Ya tienes tres anuncios. Retira uno para publicar otro.');
        throw new Error('No se pudo confirmar la publicación. Revisa los campos e intenta de nuevo.');
      }
      form.reset(); form.hidden = true; submission = null;
      byId('ad-own').checked = true; byId('ad-filter').value = '';
      await refresh();
      if (account?.id === owner) say('Anuncio publicado. Puedes revisar tus anuncios aquí.');
    } catch (err) { if (account?.id === owner) say(err.message); }
    finally { sending = button.disabled = cancel.disabled = false; }
  };
  return {clear,session};
})();
