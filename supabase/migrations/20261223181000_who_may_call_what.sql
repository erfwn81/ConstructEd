-- PostgreSQL lets everyone run a new function, so every function is closed
-- first and then opened to the callers it is for. A test compares this list
-- with the database, so a new function can't be left open by accident.

-- Only Rowmate's own functions: the ones made here, outside extensions.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
    where n.nspname in ('public', 'rowmate') and p.proowner = current_user::regrole
      and not exists (select from pg_depend as d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.signature);
  end loop;
end
$$;

-- Before signing in: the name of the class behind a link.
grant execute on function public.look_up_class(text), public.check_address(text, text) to anon, authenticated;

-- Signed in with a school email. Each one checks who is asking.
grant execute on function
  public.can_listen(text),
  public.am_in_class(uuid),
  public.suggest_nickname(text),
  public.my_school_ending(),
  public.make_class(text, text, text, text, text[], text, text),
  public.join_class(text, text, text),
  public.my_classes(),
  public.get_class(uuid),
  public.get_messages(uuid, uuid, uuid, uuid, integer),
  public.get_message(uuid),
  public.send_message(uuid, text, uuid),
  public.report_message(uuid, text),
  public.block_person(uuid, uuid),
  public.unblock_person(uuid, uuid),
  public.tap(uuid, text, uuid, text),
  public.clear_tap(uuid, text),
  public.report_topic(uuid),
  public.save_free_times(uuid, text[]),
  public.answer_suggestion(uuid, boolean),
  public.leave_group(uuid),
  public.answer_meeting(uuid, uuid, text),
  public.agree_to_names(uuid, text),
  public.delete_message(uuid),
  public.review_message(uuid, boolean),
  public.mute_person(uuid, uuid),
  public.unmute_person(uuid, uuid),
  public.pause_chat(uuid, integer),
  public.set_class_chat(uuid, boolean),
  public.replace_link(uuid),
  public.save_class_details(uuid, text, text, text, text[], text[]),
  public.get_class_settings(uuid)
to authenticated;

-- The server's own Edge Function, with the secret key.
grant execute on function
  public.matching_input(uuid),
  public.save_groups(uuid, jsonb),
  public.current_topics(uuid)
to service_role;
