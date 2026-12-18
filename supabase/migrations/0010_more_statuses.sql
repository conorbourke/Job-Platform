-- Two more ways an application can end: the employer never replied, or the
-- posting / application was deleted. Both count as closed in the app.
alter table public.applications drop constraint if exists applications_status_check;
alter table public.applications add constraint applications_status_check
  check (status in ('draft', 'applied', 'screening_call', 'in_person', 'next_scheduled', 'rejected', 'no_response', 'deleted'));
