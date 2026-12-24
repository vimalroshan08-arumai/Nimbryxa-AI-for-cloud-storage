create function public.search_document_chunks_filtered(
  p_user_id uuid, p_query text, p_embedding extensions.vector(1024), p_model text,
  p_folder_id uuid, p_file_id uuid, p_mime_types text[], p_modified_after timestamptz, p_limit integer
)
returns table(file_id uuid, file_name text, content text, page_number integer, similarity real)
language sql stable security invoker set search_path = '' as $$
  select dc.file_id, f.name, dc.content, dc.page_number,
    case when p_embedding is null then 0::real
      else (1 - (dc.embedding operator(extensions.<=>) p_embedding))::real end
  from public.document_chunks dc
  join public.files f on f.id = dc.file_id and f.user_id = dc.user_id
  where dc.user_id = (select auth.uid()) and dc.user_id = p_user_id and f.deleted_at is null
    and dc.embedding_model = coalesce(f.embedding_model, 'legacy:untracked')
    and dc.embedding_version = coalesce(f.embedding_version, '00000000-0000-0000-0000-000000000000'::uuid)
    and (p_folder_id is null or f.folder_id = p_folder_id)
    and (p_file_id is null or f.id = p_file_id)
    and (p_mime_types is null or f.mime_type = any(p_mime_types))
    and (p_modified_after is null or f.updated_at >= p_modified_after)
    and ((p_embedding is not null and dc.embedding_model = p_model) or
      (p_embedding is null and (to_tsvector('simple', dc.content) @@ plainto_tsquery('simple', p_query)
        or position(lower(p_query) in lower(f.name)) > 0)))
  order by case when p_embedding is not null then dc.embedding operator(extensions.<=>) p_embedding end,
    case when position(lower(p_query) in lower(f.name)) > 0 then 0 else 1 end, dc.file_id, dc.chunk_index
  limit least(greatest(p_limit, 1), 30);
$$;
revoke all on function public.search_document_chunks_filtered(uuid, text, extensions.vector, text, uuid, uuid, text[], timestamptz, integer) from public, anon;
grant execute on function public.search_document_chunks_filtered(uuid, text, extensions.vector, text, uuid, uuid, text[], timestamptz, integer) to authenticated;
