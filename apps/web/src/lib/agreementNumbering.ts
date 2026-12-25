import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_AGREEMENT_NUMBER_CONFIG,
  DEFAULT_TERMINATION_POLICY,
  formatAgreementNumber,
  type AgreementCustomFields,
  type AgreementNumberConfig,
  type InvestmentPaymentRecord,
  type ProposalSmsPrefValue,
  type TerminationPolicyConfig,
  type TerminationSettlementRecord,
} from '@novagreen/shared';

export interface OnHoldDealRecord {
  proposalId: string;
  heldAt: string;
  heldBy: string;
  reason: string;
}

export async function loadAgreementNumberState(sb: SupabaseClient): Promise<{
  config: AgreementNumberConfig;
  agreementMap: Record<string, string>;
  customFieldsMap: Record<string, Partial<AgreementCustomFields>>;
  terminationPolicy: TerminationPolicyConfig;
  terminatedMap: Record<string, TerminationSettlementRecord>;
  paymentsMap: Record<string, InvestmentPaymentRecord[]>;
  onHoldMap: Record<string, OnHoldDealRecord>;
  smsPrefsMap: Record<string, ProposalSmsPrefValue>;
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
      'on_hold_deals_map',
      'proposal_sms_prefs_map',
    ]);

  let config = { ...DEFAULT_AGREEMENT_NUMBER_CONFIG };
  let agreementMap: Record<string, string> = {};
  let customFieldsMap: Record<string, Partial<AgreementCustomFields>> = {};
  let terminationPolicy = { ...DEFAULT_TERMINATION_POLICY };
  let terminatedMap: Record<string, TerminationSettlementRecord> = {};
  let paymentsMap: Record<string, InvestmentPaymentRecord[]> = {};
  let onHoldMap: Record<string, OnHoldDealRecord> = {};
  let smsPrefsMap: Record<string, ProposalSmsPrefValue> = {};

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
      } else if (row.key === 'on_hold_deals_map' && row.value && typeof row.value === 'object') {
        onHoldMap = { ...(row.value as Record<string, OnHoldDealRecord>) };
      } else if (row.key === 'proposal_sms_prefs_map' && row.value && typeof row.value === 'object') {
        smsPrefsMap = { ...(row.value as Record<string, ProposalSmsPrefValue>) };
      }
    }
  }

  return { config, agreementMap, customFieldsMap, terminationPolicy, terminatedMap, paymentsMap, onHoldMap, smsPrefsMap };
}

export async function saveProposalSmsPref(
  sb: SupabaseClient,
  proposalId: string,
  sendSms: ProposalSmsPrefValue
): Promise<Record<string, ProposalSmsPrefValue>> {
  const { smsPrefsMap } = await loadAgreementNumberState(sb);
  const nextMap = { ...smsPrefsMap, [proposalId]: sendSms };
  await sb.from('system_settings').upsert({ key: 'proposal_sms_prefs_map', value: nextMap });
  return nextMap;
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

export async function saveCustomAgreementNumber(
  sb: SupabaseClient,
  proposalId: string,
  customAgreementNo: string
): Promise<string> {
  const cleaned = customAgreementNo.trim();
  const { agreementMap } = await loadAgreementNumberState(sb);
  const nextMap = { ...agreementMap, [proposalId]: cleaned };
  await sb.from('system_settings').upsert({ key: 'agreement_number_map', value: nextMap });
  return cleaned;
}

