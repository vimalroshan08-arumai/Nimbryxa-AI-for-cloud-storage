-- Owners may replace or delete objects only inside their private user folder.
create policy "Users update files in their storage folder"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'nimbryxa-files'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'nimbryxa-files'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy "Users delete files in their storage folder"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'nimbryxa-files'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
