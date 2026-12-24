alter table cloud_private.file_envelopes add column verification_checkpoint jsonb;

-- Retain the deployed gateway and private cleanup credential. The same call
-- handles staged cleanup and verification. Sweep other maintenance every 5 min.
do $migration$
declare
  current_job record;
begin
  select jobid,command into strict current_job from cron.job where jobname='cloudspace-staged-part-cleanup';
  if position('x-staged-cleanup' in current_job.command)=0 then raise exception 'Unexpected cleanup schedule'; end if;
  perform cron.alter_job(current_job.jobid,command:=rtrim(current_job.command,E' ;\n\r\t') || $extra$
    or extract(minute from now())::int % 5=0
    or exists (select 1 from public.cloud_transfers t join cloud_private.file_envelopes e on t.id=e.version_id
      where t.status in ('queued','running') and e.candidate_version is not null and e.next_check<=now())
    or exists (select 1 from cloud_private.path_jobs where retry_after<=now())
    or exists (select 1 from cloud_private.uploads u join cloud_private.file_envelopes e on e.version_id=u.transfer_id
      where u.cleanup_pending and e.next_check<=now() and e.last_lease+interval '5 minutes'<now());
  $extra$);
end
$migration$;
