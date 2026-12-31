alter table public.hay_fields
  add column timezone text,
  add column archived_at timestamptz,
  add column guest_migration_key uuid;

alter table public.hay_evaluation_schedules
  add column billing_disabled boolean not null default false;

create index hay_fields_active_user_created_at_idx
  on public.hay_fields(user_id, created_at, id)
  where archived_at is null;

create unique index hay_fields_guest_migration_key_unique_idx
  on public.hay_fields(user_id, guest_migration_key)
  where guest_migration_key is not null;

create or replace function public.hay_create_field_with_limit(
  p_user_id uuid,
  p_field_limit integer,
  p_name text,
  p_crop_type public.hay_crop_type,
  p_swath_density public.hay_swath_density,
  p_conditioning public.hay_conditioning,
  p_harvest_method public.hay_harvest_method,
  p_last_cut_timing public.hay_last_cut_timing,
  p_latitude double precision,
  p_longitude double precision,
  p_timezone text,
  p_guest_migration_key uuid
)
returns public.hay_fields
language plpgsql
set search_path = ''
as $$
declare
  v_field public.hay_fields%rowtype;
  v_active_count bigint;
begin
  if p_user_id is null
    or p_name is null
    or pg_catalog.btrim(p_name) = ''
    or pg_catalog.length(p_name) > 80
  then
    raise exception 'INVALID_FIELD';
  end if;
  if p_field_limit is not null and p_field_limit < 1 then
    raise exception 'INVALID_FIELD_LIMIT';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
    or (p_latitude is not null and (p_latitude < -90 or p_latitude > 90))
    or (p_longitude is not null and (p_longitude < -180 or p_longitude > 180))
  then
    raise exception 'INVALID_COORDINATES';
  end if;
  if p_timezone is not null and not exists (
    select 1
    from pg_catalog.pg_timezone_names
    where name = p_timezone
  ) then
    raise exception 'INVALID_TIMEZONE';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );

  if p_guest_migration_key is not null then
    select *
    into v_field
    from public.hay_fields
    where user_id = p_user_id
      and guest_migration_key = p_guest_migration_key
    for update;
    if found then
      return v_field;
    end if;

    if p_latitude is not null then
      select *
      into v_field
      from public.hay_fields
      where user_id = p_user_id
        and archived_at is null
        and latitude = p_latitude
        and longitude = p_longitude
      order by created_at, id
      limit 1
      for update;
      if found then
        return v_field;
      end if;
    end if;
  end if;

  select pg_catalog.count(*)
  into v_active_count
  from public.hay_fields
  where user_id = p_user_id
    and archived_at is null;

  if p_field_limit is not null and v_active_count >= p_field_limit then
    raise exception 'FIELD_LIMIT_REACHED';
  end if;

  insert into public.hay_fields (
    user_id,
    name,
    crop_type,
    swath_density,
    conditioning,
    harvest_method,
    last_cut_timing,
    latitude,
    longitude,
    timezone,
    guest_migration_key
  )
  values (
    p_user_id,
    pg_catalog.btrim(p_name),
    p_crop_type,
    p_swath_density,
    p_conditioning,
    p_harvest_method,
    p_last_cut_timing,
    p_latitude,
    p_longitude,
    p_timezone,
    p_guest_migration_key
  )
  returning * into v_field;

  return v_field;
end;
$$;

create or replace function public.hay_archive_field(
  p_user_id uuid,
  p_field_id uuid
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_user_id is null or p_field_id is null then
    raise exception 'FIELD_NOT_FOUND';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );

  update public.hay_fields
  set archived_at = coalesce(archived_at, pg_catalog.now())
  where id = p_field_id
    and user_id = p_user_id;

  if not found then
    raise exception 'FIELD_NOT_FOUND';
  end if;

  update public.hay_evaluation_schedules
  set enabled = false
  where user_id = p_user_id
    and field_id = p_field_id;
end;
$$;

revoke all on function public.hay_create_field_with_limit(
  uuid, integer, text, public.hay_crop_type, public.hay_swath_density,
  public.hay_conditioning, public.hay_harvest_method, public.hay_last_cut_timing,
  double precision, double precision, text, uuid
) from public, anon, authenticated;
grant execute on function public.hay_create_field_with_limit(
  uuid, integer, text, public.hay_crop_type, public.hay_swath_density,
  public.hay_conditioning, public.hay_harvest_method, public.hay_last_cut_timing,
  double precision, double precision, text, uuid
) to service_role;

revoke all on function public.hay_archive_field(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.hay_archive_field(uuid, uuid)
  to service_role;
