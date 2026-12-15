import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { GoogleGenAI } from '@google/genai';

const stravaAccessToken = defineSecret('STRAVA_ACCESS_TOKEN');
const whoopAccessToken = defineSecret('WHOOP_ACCESS_TOKEN');

/**
 * Adaptive Cycling Coach powered by Google Vertex AI Gemini (server-side IAM, zero API key needed).
 * Matches the FragEmil / TheGrid architecture: 2nd-gen Function in europe-west6 (Zurich)
 * calling Vertex AI Gemini 2.5 Flash in Europe.
 */
export const geminiCoach = onRequest(
  { region: 'europe-west6', cors: true },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    try {
      const { prompt, history = [], context } = req.body;
      const project =
        process.env.GCLOUD_PROJECT ||
        process.env.GOOGLE_CLOUD_PROJECT ||
        JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId;

      const ai = new GoogleGenAI({
        vertexai: true,
        project,
        location: 'europe-west4',
      });

      const systemInstruction = `Du bist ein moderner Radsport-Leistungsdiagnostiker und KI-Coach (Trainingslehre: Polarized 80/20, Pyramidal, Sweet Spot, Seiler, Coggan).
Schreibe immer in Schweizer Hochdeutsch (ss statt ß), präzise, motivierend und datenbasiert.
Berücksichtige immer Whoop Recovery, HRV, Ruhepuls (RHR), FTP, W/kg, PMC (CTL/ATL/TSB), Jahresfokus, Saisonhighlight und Trainingsphase.
Gib immer eine klare Empfehlung, ob der Athlet heute härter trainieren ("push"), konstant bleiben ("steady") oder regenerieren ("recover") soll.
Antworte ausschliesslich als gültiges JSON mit den Feldern:
{
  "text": "Deine Coaching-Antwort auf Deutsch (ss statt ß)",
  "readinessVerdict": "push" | "steady" | "recover",
  "suggestedWorkout": optionales Workout-Objekt mit id, title, subtitle, category ("Recovery"|"Endurance"|"Sweet Spot"|"Threshold"|"VO2 Max"), durationMin, tss, intensityFactor, scheduledDay, intervals[] (jedes Intervall mit id, name, durationSec, targetFtpPct, cadenceTarget, zone 1..6, coachCue)
}`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Athleten-Kontext:\n${JSON.stringify(context)}\n\nBisheriger Verlauf:\n${JSON.stringify(
                  history
                )}\n\nAktuelle Frage:\n${prompt}`,
              },
            ],
          },
        ],
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      res.status(200).json(parsed);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Vertex AI Gemini Coach Fehler' });
    }
  }
);

/**
 * Uploads a recorded TCX ride directly to Strava (/api/v3/uploads).
 */
export const stravaUpload = onRequest(
  { region: 'europe-west6', cors: true, secrets: [stravaAccessToken] },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    try {
      const { name, description, tcxXml } = req.body;
      const formData = new FormData();
      formData.append('data_type', 'tcx');
      formData.append('activity_type', 'VirtualRide');
      formData.append('name', name || 'FormBuilder Indoor Ride');
      formData.append('description', description || 'Recorded with FormBuilder');
      formData.append('file', new Blob([tcxXml], { type: 'application/xml' }), 'ride.tcx');

      const stravaRes = await fetch('https://www.strava.com/api/v3/uploads', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stravaAccessToken.value()}`,
        },
        body: formData,
      });

      const data = await stravaRes.json();
      res.status(stravaRes.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Strava Upload Fehler' });
    }
  }
);

/**
 * Fetches latest Recovery, HRV, and Resting Heart Rate from the Whoop Developer API.
 */
export const whoopSync = onRequest(
  { region: 'europe-west6', cors: true, secrets: [whoopAccessToken] },
  async (_req, res) => {
    try {
      const whoopRes = await fetch('https://api.prod.whoop.com/developer/v1/recovery?limit=14', {
        headers: {
          Authorization: `Bearer ${whoopAccessToken.value()}`,
        },
      });
      const data = await whoopRes.json();
      res.status(whoopRes.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Whoop Sync Fehler' });
    }
  }
);
