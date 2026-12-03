-- Allow the privileged image-processing backend to
-- read image ownership information.
-- Does not modify RLS or grant access to ordinary users.

GRANT SELECT ON TABLE public.images TO service_role;
