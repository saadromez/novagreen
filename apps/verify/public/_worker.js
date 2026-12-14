/**
 * Cloudflare Pages Advanced Mode _worker.js
 * - Handles /api/verify securely on Cloudflare's edge for BOTH Official Receipts (?r=&p=)
 *   and Official Legal Agreements (?a=&p=?) without exposing Supabase URLs or keys.
 * - Serves static assets (index.html, ngz-logo.png) via env.ASSETS.
 */

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, max-age=0',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function normalizeAgreementProductName(planName) {
  const raw = String(planName || '').trim();
  if (!raw || /novagreen\s*(agro|plantation|mutual)|privilege\s*plan/i.test(raw)) {
    return 'PRIVILEGE PLAN';
  }
  return raw.toUpperCase();
}

async function sbGet(env, path) {
  const baseUrl = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  const headers = {
    apikey: key,
    Accept: 'application/json',
    'User-Agent': 'ngz-verify-edge/1.0',
  };
  if (!key.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${key}`;
  }
  const res = await fetch(`${baseUrl}/rest/v1/${path}`, { headers });
  if (!res.ok) {
    throw new Error(`DB query failed (${res.status})`);
  }
  return res.json();
}

async function fetchCommonSettings(env) {
  const settings = await sbGet(
    env,
    'system_settings?select=key,value&key=in.(proposal_payments_map,agreement_number_map,terminated_agreements_map,on_hold_deals_map,company_profile,agreement_custom_fields_map)'
  );
  const byKey = {};
  if (Array.isArray(settings)) {
    for (const row of settings) byKey[row.key] = row.value;
  }
  return byKey;
}

function buildCompanyPayload(companyProfile) {
  return {
    name: companyProfile?.companyName || companyProfile?.name || 'NOVA GREEN ZEST (PVT) LTD.',
    regNo: companyProfile?.regNo || companyProfile?.reg_no || 'PV 00349123',
    address: companyProfile?.address || 'No. 86/C/1/1, Barns Rathwaththa Mawatha, Balangoda',
    hotline: companyProfile?.primaryPhone || companyProfile?.hotline || '+94 45 228 9814',
    email: companyProfile?.email || 'info@novagreenzest.com',
    website: companyProfile?.website || companyProfile?.web || 'www.novagreenzest.com',
  };
}

async function verifyReceipt(env, receiptNo, proposalNo) {
  const encodedProp = encodeURIComponent(proposalNo);
  const proposals = await sbGet(
    env,
    `proposals?select=id,proposal_no,principal_amount,status,plan_id,investor_id,start_date,maturity_date&proposal_no=ilike.${encodedProp}&limit=1`
  );

  if (!Array.isArray(proposals) || proposals.length === 0) {
    return jsonResponse({ verified: false, reason: 'NOT_FOUND', error: 'No matching official receipt found.' }, 404);
  }

  const proposal = proposals[0];
  const settingsByKey = await fetchCommonSettings(env);
  const paymentsMap = settingsByKey.proposal_payments_map || {};
  const agreementMap = settingsByKey.agreement_number_map || {};
  const terminatedMap = settingsByKey.terminated_agreements_map || {};
  const onHoldMap = settingsByKey.on_hold_deals_map || {};
  const companyProfile = settingsByKey.company_profile || {};

  const proposalPayments = Array.isArray(paymentsMap[proposal.id]) ? paymentsMap[proposal.id] : [];
  const targetLower = receiptNo.toLowerCase();
  const recIdx = proposalPayments.findIndex(
    (rec) => String(rec?.receiptNo || '').trim().toLowerCase() === targetLower
  );

  if (recIdx === -1) {
    return jsonResponse(
      { verified: false, reason: 'NOT_FOUND', error: 'Receipt number does not match our official records.' },
      404
    );
  }

  const rec = proposalPayments[recIdx];
  const isHandover = rec.paymentKind === 'capital_handover';

  const previouslyPaid = proposalPayments
    .slice(0, recIdx)
    .filter((x) => !x.paymentKind || x.paymentKind === 'investment_capital')
    .reduce((sum, x) => sum + Number(x.amount || 0), 0);

  const currentAmount = Number(rec.amount || 0);
  const totalInvestmentValue = Number(proposal.principal_amount || 0);
  const balanceDue = Math.max(
    0,
    totalInvestmentValue - (previouslyPaid + (isHandover ? 0 : currentAmount))
  );

  const [investors, plans] = await Promise.all([
    proposal.investor_id
      ? sbGet(env, `investors?select=full_name&id=eq.${encodeURIComponent(proposal.investor_id)}&limit=1`)
      : Promise.resolve([]),
    proposal.plan_id
      ? sbGet(env, `investment_plans?select=name&id=eq.${encodeURIComponent(proposal.plan_id)}&limit=1`)
      : Promise.resolve([]),
  ]);

  const investorName = investors?.[0]?.full_name || 'Verified Investor';
  const planName = plans?.[0]?.name || 'Privilege Plan';
  const agreementNo =
    agreementMap[proposal.id] || String(proposal.proposal_no || '').replace(/^PROP/i, 'NGZ');

  const isTerminated = Boolean(terminatedMap[proposal.id]);
  const isOnHold = !isTerminated && Boolean(onHoldMap[proposal.id]);

  const dealStatus = isTerminated
    ? 'TERMINATED'
    : isOnHold
    ? 'ON HOLD'
    : String(proposal.status || 'ACTIVE').toUpperCase();

  const paymentStatus = isHandover
    ? 'CAPITAL HANDOVER'
    : balanceDue <= 0.01
    ? 'PAID IN FULL'
    : 'PARTIAL INSTALLMENT';

  return jsonResponse({
    verified: true,
    kind: 'receipt',
    receipt: {
      receiptNo: rec.receiptNo,
      receiptKind: isHandover ? 'capital_handover' : 'investment_capital',
      proposalNo: proposal.proposal_no,
      agreementNo,
      planName,
      investorName,
      dealStatus,
      paymentStatus,
      totalInvestmentValue,
      previouslyPaid,
      currentAmount,
      balanceDue,
      paymentMethod: rec.paymentMethod || 'Cash',
      referenceNo: rec.referenceNo || null,
      paidAt: rec.paidAt || null,
    },
    company: buildCompanyPayload(companyProfile),
    verifiedAt: new Date().toISOString(),
  });
}

async function verifyAgreement(env, agreementNo, proposalNo, installmentNo) {
  const settingsByKey = await fetchCommonSettings(env);
  const agreementMap = settingsByKey.agreement_number_map || {};
  const customFieldsMap = settingsByKey.agreement_custom_fields_map || {};
  const paymentsMap = settingsByKey.proposal_payments_map || {};
  const terminatedMap = settingsByKey.terminated_agreements_map || {};
  const onHoldMap = settingsByKey.on_hold_deals_map || {};
  const companyProfile = settingsByKey.company_profile || {};

  const targetAgrLower = agreementNo.toLowerCase();
  let matchedProposalId = null;

  for (const [propId, val] of Object.entries(agreementMap)) {
    if (String(val || '').trim().toLowerCase() === targetAgrLower) {
      matchedProposalId = propId;
      break;
    }
  }
  if (!matchedProposalId) {
    for (const [propId, custom] of Object.entries(customFieldsMap)) {
      if (String(custom?.agreementNo || '').trim().toLowerCase() === targetAgrLower) {
        matchedProposalId = propId;
        break;
      }
    }
  }

  let proposals = [];
  if (matchedProposalId) {
    proposals = await sbGet(
      env,
      `proposals?select=id,proposal_no,principal_amount,annual_interest_rate,tenure_months,payout_frequency,status,plan_id,investor_id,start_date,maturity_date&id=eq.${encodeURIComponent(matchedProposalId)}&limit=1`
    );
  }
  if ((!Array.isArray(proposals) || proposals.length === 0) && proposalNo) {
    proposals = await sbGet(
      env,
      `proposals?select=id,proposal_no,principal_amount,annual_interest_rate,tenure_months,payout_frequency,status,plan_id,investor_id,start_date,maturity_date&proposal_no=ilike.${encodeURIComponent(proposalNo)}&limit=1`
    );
  }
  if (!Array.isArray(proposals) || proposals.length === 0) {
    const altProp = agreementNo.replace(/^NGZ-/i, 'PROP-');
    proposals = await sbGet(
      env,
      `proposals?select=id,proposal_no,principal_amount,annual_interest_rate,tenure_months,payout_frequency,status,plan_id,investor_id,start_date,maturity_date&or=(proposal_no.ilike.${encodeURIComponent(agreementNo)},proposal_no.ilike.${encodeURIComponent(altProp)})&limit=1`
    );
  }

  if (!Array.isArray(proposals) || proposals.length === 0) {
    return jsonResponse(
      { verified: false, reason: 'NOT_FOUND', error: 'No matching official investment agreement found.' },
      404
    );
  }

  const proposal = proposals[0];
  const resolvedAgrNo =
    customFieldsMap?.[proposal.id]?.agreementNo ||
    agreementMap[proposal.id] ||
    String(proposal.proposal_no || '').replace(/^PROP/i, 'NGZ');

  if (
    resolvedAgrNo &&
    agreementMap[proposal.id] &&
    String(agreementMap[proposal.id]).trim().toLowerCase() !== targetAgrLower &&
    String(proposal.proposal_no || '').trim().toLowerCase() !== targetAgrLower
  ) {
    return jsonResponse(
      { verified: false, reason: 'NOT_FOUND', error: 'Agreement number does not match our official records.' },
      404
    );
  }

  const [investors, plans] = await Promise.all([
    proposal.investor_id
      ? sbGet(env, `investors?select=full_name&id=eq.${encodeURIComponent(proposal.investor_id)}&limit=1`)
      : Promise.resolve([]),
    proposal.plan_id
      ? sbGet(env, `investment_plans?select=name&id=eq.${encodeURIComponent(proposal.plan_id)}&limit=1`)
      : Promise.resolve([]),
  ]);

  const investorName = customFieldsMap?.[proposal.id]?.investorName || investors?.[0]?.full_name || 'Verified Investor';
  const rawPlanName = customFieldsMap?.[proposal.id]?.planName || plans?.[0]?.name || 'Privilege Plan';
  const productTitle = normalizeAgreementProductName(rawPlanName);

  const isTerminated = Boolean(terminatedMap[proposal.id]);
  const isOnHold = !isTerminated && Boolean(onHoldMap[proposal.id]);
  const rawStatus = String(proposal.status || '').toLowerCase();
  const dealStatus = isTerminated
    ? 'TERMINATED'
    : isOnHold
    ? 'ON HOLD'
    : rawStatus === 'approved'
    ? 'ACTIVE'
    : rawStatus === 'rejected'
    ? 'REJECTED'
    : rawStatus === 'draft'
    ? 'DRAFT'
    : 'PENDING APPROVAL';

  if (installmentNo) {
    const instNum = Number(installmentNo);
    const payouts = Number.isFinite(instNum) && instNum > 0
      ? await sbGet(
          env,
          `investor_payouts?select=id,installment_no,payout_type,due_date,amount,status,paid_at,bank_reference&proposal_id=eq.${encodeURIComponent(proposal.id)}&installment_no=eq.${instNum}&limit=1`
        )
      : [];
    if (!Array.isArray(payouts) || payouts.length === 0) {
      return jsonResponse(
        { verified: false, reason: 'NOT_FOUND', error: 'Benefit installment record not found for this agreement.' },
        404
      );
    }
    const pay = payouts[0];
    return jsonResponse({
      verified: true,
      kind: 'benefit',
      benefit: {
        agreementNo: resolvedAgrNo,
        proposalNo: proposal.proposal_no,
        investorName,
        productTitle,
        installmentNo: pay.installment_no,
        payoutType: String(pay.payout_type || 'interest').replace(/_/g, ' ').toUpperCase(),
        amount: Number(pay.amount || 0),
        payoutStatus: String(pay.status || 'scheduled').toUpperCase(),
        dueDate: pay.due_date,
        paidAt: pay.paid_at || null,
        bankReference: pay.bank_reference || null,
        dealStatus,
      },
      company: buildCompanyPayload(companyProfile),
      verifiedAt: new Date().toISOString(),
    });
  }

  const propPayments = Array.isArray(paymentsMap[proposal.id]) ? paymentsMap[proposal.id] : [];
  const totalCapitalPaid = propPayments
    .filter((x) => !x.paymentKind || x.paymentKind === 'investment_capital')
    .reduce((sum, x) => sum + Number(x.amount || 0), 0);
  const principalAmount = Number(customFieldsMap?.[proposal.id]?.principalAmount ?? proposal.principal_amount ?? 0);
  const balanceDue = Math.max(0, principalAmount - totalCapitalPaid);

  const yearsFloat = Number(proposal.tenure_months || 12) / 12;
  const termLabel =
    customFieldsMap?.[proposal.id]?.cultivationTermLabel ||
    (Number.isInteger(yearsFloat) ? `${yearsFloat} Year${yearsFloat === 1 ? '' : 's'}` : `${yearsFloat.toFixed(1)} Years`);

  return jsonResponse({
    verified: true,
    kind: 'agreement',
    agreement: {
      agreementNo: resolvedAgrNo,
      proposalNo: proposal.proposal_no,
      productTitle,
      planName: rawPlanName,
      investorName,
      dealStatus,
      principalAmount,
      annualInterestRate: Number(proposal.annual_interest_rate || 0),
      tenureMonths: Number(proposal.tenure_months || 12),
      termLabel,
      payoutFrequency: String(proposal.payout_frequency || 'monthly').replace('_', ' ').toUpperCase(),
      startDate: customFieldsMap?.[proposal.id]?.startDate || proposal.start_date,
      maturityDate: customFieldsMap?.[proposal.id]?.maturityDate || proposal.maturity_date,
      totalCapitalPaid,
      balanceDue,
    },
    company: buildCompanyPayload(companyProfile),
    verifiedAt: new Date().toISOString(),
  });
}

async function handleVerify(request, env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse({ verified: false, error: 'Verification service not configured.' }, 503);
  }

  const url = new URL(request.url);
  const receiptNo = (url.searchParams.get('r') || '').trim();
  const proposalNo = (url.searchParams.get('p') || '').trim();
  const agreementNo = (url.searchParams.get('a') || '').trim();
  const installmentNo = (url.searchParams.get('i') || '').trim();

  try {
    if (agreementNo) {
      return await verifyAgreement(env, agreementNo, proposalNo, installmentNo);
    }
    if (!receiptNo || !proposalNo) {
      return jsonResponse(
        {
          verified: false,
          error: 'Receipt/Agreement Number and Proposal Reference are required for verification.',
        },
        400
      );
    }
    return await verifyReceipt(env, receiptNo, proposalNo);
  } catch (_err) {
    return jsonResponse(
      { verified: false, error: 'Unable to complete verification right now. Please try again.' },
      500
    );
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/verify') {
      return handleVerify(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
