/**
 * Cloudflare Pages Function: /api/verify
 * Securely verifies Nova Green Zest (Pvt) Ltd. official payment receipts
 * against the live database without exposing any backend URLs or keys to the browser.
 *
 * Required query params:
 *   r = Receipt Number (e.g. RCP-2026-0001)
 *   p = Proposal Reference (e.g. PROP-2026-0001)
 */

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, max-age=0',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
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

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse({ verified: false, error: 'Verification service not configured.' }, 503);
  }

  const url = new URL(request.url);
  const receiptNo = (url.searchParams.get('r') || '').trim();
  const proposalNo = (url.searchParams.get('p') || '').trim();

  if (!receiptNo || !proposalNo) {
    return jsonResponse(
      {
        verified: false,
        error: 'Both Receipt Number and Proposal Reference are required for verification.',
      },
      400
    );
  }

  try {
    // 1. Fetch proposal matching proposal_no (case-insensitive)
    const encodedProp = encodeURIComponent(proposalNo);
    const proposals = await sbGet(
      env,
      `proposals?select=id,proposal_no,principal_amount,status,plan_id,investor_id,start_date,maturity_date&proposal_no=ilike.${encodedProp}&limit=1`
    );

    if (!Array.isArray(proposals) || proposals.length === 0) {
      return jsonResponse({ verified: false, reason: 'NOT_FOUND', error: 'No matching official receipt found.' }, 404);
    }

    const proposal = proposals[0];

    // 2. Fetch system_settings keys needed for payment receipts, agreement numbers, deal status, and company profile
    const settings = await sbGet(
      env,
      `system_settings?select=key,value&key=in.(proposal_payments_map,agreement_number_map,terminated_agreements_map,on_hold_deals_map,company_profile)`
    );

    const settingsByKey = {};
    if (Array.isArray(settings)) {
      for (const row of settings) {
        settingsByKey[row.key] = row.value;
      }
    }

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

    // Compute exact financial breakdown as of this receipt
    const previouslyPaid = proposalPayments
      .slice(0, recIdx)
      .filter((x) => x.paymentKind === 'investment_capital')
      .reduce((sum, x) => sum + Number(x.amount || 0), 0);

    const currentAmount = Number(rec.amount || 0);
    const totalInvestmentValue = Number(proposal.principal_amount || 0);
    const balanceDue = Math.max(
      0,
      totalInvestmentValue - (previouslyPaid + (isHandover ? 0 : currentAmount))
    );

    // 3. Fetch Investor full name & Plan name (ONLY non-sensitive public verification fields)
    const [investors, plans] = await Promise.all([
      proposal.investor_id
        ? sbGet(env, `investors?select=full_name&id=eq.${encodeURIComponent(proposal.investor_id)}&limit=1`)
        : Promise.resolve([]),
      proposal.plan_id
        ? sbGet(env, `investment_plans?select=name&id=eq.${encodeURIComponent(proposal.plan_id)}&limit=1`)
        : Promise.resolve([]),
    ]);

    const investorName = investors?.[0]?.full_name || 'Verified Investor';
    const planName = plans?.[0]?.name || 'Short Term Crop Cultivation';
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
      company: {
        name: companyProfile.companyName || 'NOVA GREEN ZEST (PVT) LTD.',
        regNo: companyProfile.regNo || 'PV 00349123',
        address: companyProfile.address || 'No. 86/C/1/1, Barns Rathwaththa Mawatha, Balangoda',
        hotline: companyProfile.primaryPhone || '+94 45 228 9814',
        email: companyProfile.email || 'info@novagreenzest.com',
        website: companyProfile.website || 'www.novagreenzest.com',
      },
      verifiedAt: new Date().toISOString(),
    });
  } catch (_err) {
    return jsonResponse(
      { verified: false, error: 'Unable to complete verification right now. Please try again.' },
      500
    );
  }
}
