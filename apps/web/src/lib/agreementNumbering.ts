import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_AGREEMENT_NUMBER_CONFIG,
  DEFAULT_TERMINATION_POLICY,
  formatAgreementNumber,
  type AgreementCustomFields,
  type AgreementNumberConfig,
  type InvestmentPaymentRecord,
  type TerminationPolicyConfig,
  type TerminationSettlementRecord,
} from '@novagreen/shared';

export async function loadAgreementNumberState(sb: SupabaseClient): Promise<{
  config: AgreementNumberConfig;
  agreementMap: Record<string, string>;
  customFieldsMap: Record<string, Partial<AgreementCustomFields>>;
  terminationPolicy: TerminationPolicyConfig;
  terminatedMap: Record<string, TerminationSettlementRecord>;
  paymentsMap: Record<string, InvestmentPaymentRecord[]>;
}> {
  const { data } = await sb
    .from('system_settings')
    .select('key, value')
    .in('key', [
      'agreement_numbering_config',
      'agreement_number_map',
      'agreement_custom_fields_map',
      'termination_policy_config',
      'terminated_agreements_map',
      'proposal_payments_map',
    ]);

  let config = { ...DEFAULT_AGREEMENT_NUMBER_CONFIG };
  let agreementMap: Record<string, string> = {};
  let customFieldsMap: Record<string, Partial<AgreementCustomFields>> = {};
  let terminationPolicy = { ...DEFAULT_TERMINATION_POLICY };
  let terminatedMap: Record<string, TerminationSettlementRecord> = {};
  let paymentsMap: Record<string, InvestmentPaymentRecord[]> = {};

  if (data) {
    for (const row of data) {
      if (row.key === 'agreement_numbering_config' && row.value) {
        config = { ...DEFAULT_AGREEMENT_NUMBER_CONFIG, ...(row.value as Partial<AgreementNumberConfig>) };
      } else if (row.key === 'agreement_number_map' && row.value && typeof row.value === 'object') {
        agreementMap = { ...(row.value as Record<string, string>) };
      } else if (row.key === 'agreement_custom_fields_map' && row.value && typeof row.value === 'object') {
        customFieldsMap = { ...(row.value as Record<string, Partial<AgreementCustomFields>>) };
      } else if (row.key === 'termination_policy_config' && row.value) {
        terminationPolicy = { ...DEFAULT_TERMINATION_POLICY, ...(row.value as Partial<TerminationPolicyConfig>) };
      } else if (row.key === 'terminated_agreements_map' && row.value && typeof row.value === 'object') {
        terminatedMap = { ...(row.value as Record<string, TerminationSettlementRecord>) };
      } else if (row.key === 'proposal_payments_map' && row.value && typeof row.value === 'object') {
        paymentsMap = { ...(row.value as Record<string, InvestmentPaymentRecord[]>) };
      }
    }
  }

  return { config, agreementMap, customFieldsMap, terminationPolicy, terminatedMap, paymentsMap };
}

export async function saveAgreementCustomFields(
  sb: SupabaseClient,
  proposalId: string,
  fields: Partial<AgreementCustomFields>
): Promise<Record<string, Partial<AgreementCustomFields>>> {
  const { customFieldsMap } = await loadAgreementNumberState(sb);
  const nextMap = { ...customFieldsMap, [proposalId]: fields };
  await sb.from('system_settings').upsert({ key: 'agreement_custom_fields_map', value: nextMap });
  return nextMap;
}

export async function allocateAgreementNumberForProposal(
  sb: SupabaseClient,
  params: {
    proposalId: string;
    startDate?: string;
    branchCode?: string | null;
  }
): Promise<string> {
  const { config, agreementMap } = await loadAgreementNumberState(sb);
  if (agreementMap[params.proposalId]) {
    return agreementMap[params.proposalId];
  }

  const seq = Math.max(1, Number(config.nextSequence || 101));
  const generatedNo = formatAgreementNumber(config, seq, {
    date: params.startDate,
    branchCode: params.branchCode,
  });

  const nextMap = { ...agreementMap, [params.proposalId]: generatedNo };
  const nextConfig: AgreementNumberConfig = { ...config, nextSequence: seq + 1 };

  await sb.from('system_settings').upsert([
    { key: 'agreement_number_map', value: nextMap },
    { key: 'agreement_numbering_config', value: nextConfig },
  ]);

  return generatedNo;
}
