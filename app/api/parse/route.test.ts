import { describe, it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { parseVoiceBill } from "@/lib/voiceParser";

describe("POST /api/parse", () => {
  const originalKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalKey;
    }
    vi.restoreAllMocks();
  });

  it("runs deterministic local fallback cleanly with HTTP 200 when GEMINI_API_KEY is unset", async () => {
    delete process.env.GEMINI_API_KEY;

    const req = new NextRequest("http://localhost:3000/api/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript:
          "Ramesh ji ke 2BHK painting ka estimate banao: Asian Paints Royale 4 bucket 3,200 each, putty aur primer 4,500, labour 14,000, 50% advance—nahi, 4 nahi 5 bucket kar do.",
        mode: "create",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.engine).toBe("local-zero-key");
    expect(data.bill.grandTotal).toBe(34500);
    expect(data.bill.advanceAmount).toBe(17250);
  });

  it("retries with gemini-3.1-flash-lite on 429 from gemini-3.5-flash-lite and computes math deterministically", async () => {
    process.env.GEMINI_API_KEY = "test-mock-key";

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        customerName: "Bhavesh ji",
                        docType: "Estimate",
                        gstEnabled: false,
                        advancePct: 50,
                        items: [
                          { name: "Asian Paints Royale", qty: 5, unit: "bucket", rate: 3200 },
                          { name: "Putty & Primer", qty: 1, unit: "job", rate: 4500 },
                          { name: "Labour", qty: 1, unit: "job", rate: 15000 },
                        ],
                        changeSummary: "Updated Labour to Rs. 15,000",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const baseBill = parseVoiceBill(
      "Bhavesh ji ke painting ka estimate banao: Royale 5 bucket 3200, putty 4500, labour 14000, 50% advance"
    ).bill;

    const req = new NextRequest("http://localhost:3000/api/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript: "labour 14000 nahi 15000 kar do",
        mode: "fix",
        existingBill: baseBill,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain("gemini-3.5-flash-lite");
    expect(String(fetchMock.mock.calls[1][0])).toContain("gemini-3.1-flash-lite");

    const data = await res.json();
    expect(data.engine).toBe("gemini-cloud");
    expect(data.model).toBe("gemini-3.1-flash-lite");
    expect(data.changeSummary).toBe("Updated Labour to Rs. 15,000");
    // Deterministic TypeScript math verification
    expect(data.bill.items[0].subtotal).toBe(16000);
    expect(data.bill.grandTotal).toBe(35500);
    expect(data.bill.advanceAmount).toBe(17750);
  });

  it("handles plain-text bodies and partial existingBill cleanly without 400", async () => {
    delete process.env.GEMINI_API_KEY;

    const req = new NextRequest("http://localhost:3000/api/parse", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "Ramesh ji ka estimate banao: Royale 5 bucket 3200 each",
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.bill.grandTotal).toBe(16000);
  });
});
