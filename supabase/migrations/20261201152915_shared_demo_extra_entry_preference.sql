-- Refresh other screens in the same demo when the saved explanation preference changes.
create trigger personal_demo_extra_entry_preference_changed
  after update of extra_entry_explainer_acknowledged_at on public.customer_profiles
  for each row when (old.extra_entry_explainer_acknowledged_at is distinct from new.extra_entry_explainer_acknowledged_at)
  execute function demo_private.mark_personal_demo_changed();
