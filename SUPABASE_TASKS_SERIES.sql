-- =====================================================
-- 🔁 TASKS RECORRENTES / SÉRIES
-- Execute no SQL Editor do Supabase.
-- =====================================================
--
-- Adiciona `series_id` à tabela tasks para agrupar várias
-- tarefas que foram criadas em conjunto (padrão de repetição
-- ou escolha manual de várias datas).
-- - Tarefa individual: series_id = NULL.
-- - Tarefas de uma série: partilham o mesmo series_id.
-- =====================================================

alter table public.tasks add column if not exists series_id uuid;
create index if not exists tasks_series_idx on public.tasks(series_id) where series_id is not null;

-- --------------------------------------------------
-- RPC: criar uma série de tarefas atomicamente
-- --------------------------------------------------
create or replace function public.create_task_series(
  p_family_id uuid,
  p_title text,
  p_dates date[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_is_member boolean;
  new_series uuid := gen_random_uuid();
  d date;
begin
  if p_title is null or length(trim(p_title)) = 0 then
    raise exception 'Título obrigatório';
  end if;
  if p_dates is null or array_length(p_dates, 1) is null then
    raise exception 'Nenhuma data fornecida';
  end if;

  select exists(select 1 from public.members where family_id = p_family_id and user_id = auth.uid())
    into caller_is_member;
  if not coalesce(caller_is_member, false) then
    raise exception 'Sem permissão para esta família';
  end if;

  foreach d in array p_dates loop
    insert into public.tasks (family_id, entry_date, title, series_id, created_by)
    values (p_family_id, d, trim(p_title), new_series, auth.uid());
  end loop;

  return new_series;
end;
$$;

alter function public.create_task_series(uuid, text, date[]) owner to postgres;
revoke all on function public.create_task_series(uuid, text, date[]) from public;
grant execute on function public.create_task_series(uuid, text, date[]) to authenticated;

-- --------------------------------------------------
-- RPC: apagar toda a série de tarefas
-- --------------------------------------------------
create or replace function public.delete_task_series(p_series_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_family_id uuid;
  caller_is_member boolean;
  rows_deleted integer;
begin
  select family_id into target_family_id from public.tasks where series_id = p_series_id limit 1;
  if target_family_id is null then
    return 0;
  end if;

  select exists(select 1 from public.members where family_id = target_family_id and user_id = auth.uid())
    into caller_is_member;
  if not coalesce(caller_is_member, false) then
    raise exception 'Sem permissão';
  end if;

  delete from public.tasks where series_id = p_series_id;
  get diagnostics rows_deleted = row_count;
  return rows_deleted;
end;
$$;

alter function public.delete_task_series(uuid) owner to postgres;
revoke all on function public.delete_task_series(uuid) from public;
grant execute on function public.delete_task_series(uuid) to authenticated;
