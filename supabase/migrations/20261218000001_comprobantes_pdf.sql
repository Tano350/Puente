-- Los PDF se guardan en el mismo bucket privado y conservan las políticas existentes.
update storage.buckets
set allowed_mime_types = array['image/jpeg', 'application/pdf']
where id = 'boletas' and public = false;
