import { Resend } from "https://esm.sh/resend@4.0.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

type ProjectRecord = {
  id?: string;
  user_id?: string;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  timeline?: string | null;
  services?: unknown;
  description?: string | null;
  status?: string | null;
  created_at?: string | null;
};

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function asText(value: unknown, fallback = "Not provided"): string {
  if (value === null || value === undefined || value === "") return fallback;
  if (Array.isArray(value)) return value.map(String).join(", ") || fallback;
  return String(value);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, {
      status: 405,
      headers: corsHeaders,
    });
  }

  const expectedSecret = Deno.env.get("NOTIFICATION_WEBHOOK_SECRET");
  const receivedSecret = req.headers.get("x-webhook-secret");

  if (!expectedSecret || !receivedSecret || receivedSecret !== expectedSecret) {
    return Response.json({ error: "Unauthorized" }, {
      status: 401,
      headers: corsHeaders,
    });
  }

  const resendApiKey = Deno.env.get("re_F1TPN5D3_9srRUbj137WrY9CDhu1YNdBd");
  const adminEmail = Deno.env.get("dheerajkumar14243@gmail.com");
  const fromEmail = Deno.env.get("PantherDev <notifications@pantherdev.tech>");

  if (!resendApiKey || !adminEmail || !fromEmail) {
    console.error("Missing one or more required environment secrets.");
    return Response.json({ error: "Notification service is not configured" }, {
      status: 500,
      headers: corsHeaders,
    });
  }

  let payload: { type?: string; table?: string; schema?: string; record?: ProjectRecord };
  try {
    payload = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, {
      status: 400,
      headers: corsHeaders,
    });
  }

  // Only process INSERT events for the intended table.
  if (payload.type !== "INSERT" || payload.table !== "client_projects" ||
      payload.schema !== "public" || !payload.record) {
    return Response.json({ ignored: true, reason: "Not a client project INSERT event" }, {
      status: 200,
      headers: corsHeaders,
    });
  }

  const project = payload.record;
  const clientEmail = project.email?.trim();
  if (!clientEmail) {
    return Response.json({ error: "Project record has no client email" }, {
      status: 400,
      headers: corsHeaders,
    });
  }

  const resend = new Resend(resendApiKey);
  const clientName = [project.first_name, project.last_name].filter(Boolean).join(" ") || "there";
  const services = asText(project.services);
  const description = asText(project.description);
  const timeline = asText(project.timeline);
  const company = asText(project.company);
  const status = asText(project.status, "pending");

  const adminHtml = `
    <div style="font-family:Arial,sans-serif;line-height:1.6;color:#222">
      <h2>New PantherDev client registration</h2>
      <p>A new project registration has been received.</p>
      <table cellpadding="8" cellspacing="0" style="border-collapse:collapse">
        <tr><td><b>Client</b></td><td>${escapeHtml(clientName)}</td></tr>
        <tr><td><b>Email</b></td><td>${escapeHtml(clientEmail)}</td></tr>
        <tr><td><b>Phone</b></td><td>${escapeHtml(asText(project.phone))}</td></tr>
        <tr><td><b>Company</b></td><td>${escapeHtml(company)}</td></tr>
        <tr><td><b>Timeline</b></td><td>${escapeHtml(timeline)}</td></tr>
        <tr><td><b>Services</b></td><td>${escapeHtml(services)}</td></tr>
        <tr><td><b>Status</b></td><td>${escapeHtml(status)}</td></tr>
        <tr><td><b>Project description</b></td><td>${escapeHtml(description)}</td></tr>
        <tr><td><b>Project record ID</b></td><td>${escapeHtml(project.id ?? "Not available")}</td></tr>
      </table>
      <p>Review the project in your secure admin workflow.</p>
    </div>`;

  const clientHtml = `
    <div style="font-family:Arial,sans-serif;line-height:1.6;color:#222">
      <h2>Thanks for contacting PantherDev, ${escapeHtml(clientName)}!</h2>
      <p>We have received your project registration.</p>
      <p><b>Company:</b> ${escapeHtml(company)}<br>
      <b>Requested timeline:</b> ${escapeHtml(timeline)}<br>
      <b>Services:</b> ${escapeHtml(services)}<br>
      <b>Current status:</b> ${escapeHtml(status)}</p>
      <p>Our team will review your brief and follow up with next steps and a proposal.</p>
      <p>If you did not submit this registration, please reply to this email to let us know.</p>
      <p>— PantherDev</p>
    </div>`;

  // Send both messages; report partial failures so they can be investigated/retried.
  const [adminResult, clientResult] = await Promise.all([
    resend.emails.send({
      from: fromEmail,
      to: [adminEmail],
      subject: `New client registration: ${clientName}`,
      html: adminHtml,
      replyTo: clientEmail,
    }),
    resend.emails.send({
      from: fromEmail,
      to: [clientEmail],
      subject: "We received your PantherDev project registration",
      html: clientHtml,
    }),
  ]);

  const failures: string[] = [];
  if (adminResult.error) {
    console.error("Admin email failed:", adminResult.error);
    failures.push("admin");
  }
  if (clientResult.error) {
    console.error("Client email failed:", clientResult.error);
    failures.push("client");
  }

  if (failures.length) {
    return Response.json({
      ok: false,
      message: "One or more emails failed to send",
      failedRecipients: failures,
    }, { status: 502, headers: corsHeaders });
  }

  return Response.json({
    ok: true,
    adminEmailSent: true,
    clientEmailSent: true,
  }, { status: 200, headers: corsHeaders });
});
