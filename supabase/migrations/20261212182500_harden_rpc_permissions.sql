-- ============================================================================
-- Iris Barber — Harden Function Privileges & Minimize SECURITY DEFINER Surface
-- ============================================================================

ALTER FUNCTION public.get_my_barber_id() SECURITY INVOKER;
ALTER FUNCTION public.barber_complete_appointment(uuid, text) SECURITY INVOKER;
ALTER FUNCTION public.barber_cancel_or_suggest_appointment(uuid, text, boolean, date, time) SECURITY INVOKER;

REVOKE ALL ON FUNCTION public.enforce_anti_duplicity_self_appointment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.barber_complete_appointment(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.barber_cancel_or_suggest_appointment(uuid, text, boolean, date, time) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.barber_complete_appointment(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.barber_cancel_or_suggest_appointment(uuid, text, boolean, date, time) TO authenticated;
