-- The full list of who may call what, in place of the earlier one. PostgreSQL
-- lets everyone run a new function, so every function is closed first and then
-- opened to the callers it is for. A test compares this list with the database.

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

-- Before signing in: the name of the class behind a link, and the link in an
-- email that turns emails off.
grant execute on function
  public.look_up_class(text),
  public.check_address(text, text),
  public.turn_emails_off(text)
to anon, authenticated;

-- Signed in with a school email. Each one checks who is asking.
grant execute on function
  public.can_listen(text),
  public.am_student_in(uuid),
  public.suggest_nickname(text),
  public.my_school_ending(),
  public.make_class(text, text, text, text, text[], text, text),
  public.join_class(text, text, text),
  public.my_classes(),
  public.set_emails(boolean),
  public.get_class(uuid),
  public.get_person(uuid, uuid),
  public.switch_to_real_name(uuid, text),
  public.save_tags(uuid, text[], text),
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
  public.join_open_group(uuid),
  public.leave_group(uuid),
  public.answer_meeting(uuid, uuid, text),
  public.agree_to_names(uuid, text),
  public.write_privately(uuid, uuid, text),
  public.answer_private_request(uuid, boolean),
  public.saw_private_chat(uuid),
  public.set_private_messages(uuid, boolean),
  public.answer_help_request(uuid, uuid, boolean),
  public.delete_message(uuid),
  public.review_message(uuid, boolean),
  public.mute_person(uuid, uuid),
  public.unmute_person(uuid, uuid),
  public.pause_chat(uuid, integer),
  public.get_class_settings(uuid),
  public.ask_to_help(uuid, uuid),
  public.remove_helper(uuid, uuid),
  public.invite_teacher(uuid, text),
  public.cancel_invitation(uuid, uuid),
  public.remove_teacher(uuid, uuid),
  public.set_class_chat(uuid, boolean),
  public.replace_link(uuid),
  public.save_class_details(uuid, text, text, text, text[], text[])
to authenticated;

-- The server's own Edge Functions, with the secret key.
grant execute on function
  public.matching_input(uuid),
  public.save_groups(uuid, jsonb),
  public.current_topics(uuid, text),
  public.save_meanings(uuid, jsonb),
  public.take_emails(uuid),
  public.emails_sent(uuid, uuid[])
to service_role;
