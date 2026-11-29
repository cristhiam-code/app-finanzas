-- Match production's immediate AFTER-trigger semantics for reciprocal
-- legacy debt/credit link integrity. No application rows are modified.
DROP TRIGGER IF EXISTS app_data_legacy_link_integrity ON public.app_data;
CREATE TRIGGER app_data_legacy_link_integrity
AFTER INSERT OR DELETE OR UPDATE ON public.app_data
FOR EACH ROW EXECUTE FUNCTION public.assert_legacy_credit_link_integrity();

DROP TRIGGER IF EXISTS credit_contracts_legacy_link_integrity ON public.credit_contracts;
CREATE TRIGGER credit_contracts_legacy_link_integrity
AFTER INSERT OR DELETE OR UPDATE ON public.credit_contracts
FOR EACH ROW EXECUTE FUNCTION public.assert_legacy_credit_link_integrity();
