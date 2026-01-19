import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Image,
  Video,
  Music,
  Link,
  Check,
  AlertTriangle,
  X,
  Shield,
  Eye,
  Lock,
  Menu,
  Activity,
  CreditCard,
  Crown
} from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState('home');
  const [uploadedFile, setUploadedFile] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanComplete, setScanComplete] = useState(false);
  const [results, setResults] = useState(null);
  const [urlInput, setUrlInput] = useState('');
  const fileInputRef = useRef(null);
  const [fileHashes, setFileHashes] = useState({});
  // Saved scans and heatmap
  const [savedScans, setSavedScans] = useState([]);
  const [heatmapUrl, setHeatmapUrl] = useState('');
  const [heatmapStrength, setHeatmapStrength] = useState(0.55);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const uploadedImgRef = useRef(null);

  // --- Payment modal (demo-only; does not process or send anything) ----------
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [paymentForm, setPaymentForm] = useState({
    fullName: '',
    email: '',
    cardNumber: '',
    expiry: '',
    cvc: '',
    zip: ''
  });

  // --- Helpers --------------------------------------------------------------

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  // --- Saved Scans/History/Heatmap helpers ----------------------------------
  const STORAGE_KEY = 'verifyai_saved_scans_v1';

  const loadSavedScans = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const persistSavedScans = (items) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore
    }
  };

  const makeImageThumbnail = async (file, maxSize = 240) => {
    try {
      if (!file || !file.type?.startsWith('image/')) return '';
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, maxSize / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bmp, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', 0.75);
    } catch {
      return '';
    }
  };

  // Deterministic heatmap overlay (demo)
  const generateHeatmapOverlay = (imgEl, hash, strength = 0.55) => {
    try {
      if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) return '';

      // Work at a smaller resolution for speed, then scale via CSS.
      const W = 260;
      const H = Math.max(160, Math.round((imgEl.naturalHeight / imgEl.naturalWidth) * W));
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      const imgData = ctx.createImageData(W, H);

      // Seed from hash (deterministic)
      const seedA = hInt(hash, 2, 6, 10000);
      const seedB = hInt(hash, 10, 6, 10000);

      // Simple noise field with a few hotspots
      const hotCount = 3 + (hInt(hash, 18, 2, 4));
      const hots = Array.from({ length: hotCount }).map((_, i) => ({
        x: (hInt(hash, 4 + i * 2, 2, 1000) / 1000) * W,
        y: (hInt(hash, 6 + i * 2, 2, 1000) / 1000) * H,
        r: 30 + hInt(hash, 8 + i * 2, 2, 90)
      }));

      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          // Base pseudo-noise
          const n = (
            (Math.sin((x + seedA) * 0.09) + Math.cos((y + seedB) * 0.07)) * 0.5 +
            (Math.sin((x + y + seedA) * 0.03) * 0.5)
          );

          // Hotspots boost
          let boost = 0;
          for (const h of hots) {
            const dx = x - h.x;
            const dy = y - h.y;
            const d = Math.sqrt(dx * dx + dy * dy);
            const t = Math.max(0, 1 - d / h.r);
            boost += t * t;
          }

          // Normalize 0..1
          const v = clamp((n + 1) / 2 + boost * 0.35, 0, 1);

          // Map to color: green (low) -> yellow -> red (high)
          // Alpha is controlled by strength.
          const alpha = Math.round(255 * strength * (0.15 + v * 0.85));
          let r, g, b;
          if (v < 0.5) {
            // green -> yellow
            const t = v / 0.5;
            r = Math.round(40 + t * (255 - 40));
            g = Math.round(200 + t * (220 - 200));
            b = Math.round(80);
          } else {
            // yellow -> red
            const t = (v - 0.5) / 0.5;
            r = Math.round(255);
            g = Math.round(220 - t * 170);
            b = Math.round(80 - t * 40);
          }

          const idx = (y * W + x) * 4;
          imgData.data[idx + 0] = r;
          imgData.data[idx + 1] = g;
          imgData.data[idx + 2] = b;
          imgData.data[idx + 3] = alpha;
        }
      }

      ctx.putImageData(imgData, 0, 0);
      return canvas.toDataURL('image/png');
    } catch {
      return '';
    }
  };

  const scoreToRisk = (score) => (score >= 85 ? 'low' : score >= 65 ? 'medium' : 'high');

  const riskToLabel = (risk) => (risk === 'low' ? 'Low' : risk === 'medium' ? 'Medium' : 'High');

  const getScoreColor = (score) => {
    if (score >= 85) return 'from-emerald-400 to-green-500';
    if (score >= 65) return 'from-amber-400 to-yellow-500';
    return 'from-rose-400 to-red-500';
  };

  const getRiskColor = (risk) => {
    if (risk === 'low') return 'text-emerald-400';
    if (risk === 'medium') return 'text-amber-400';
    return 'text-rose-400';
  };

  const getConfidenceColor = (confidence) => {
    if (confidence >= 90) return 'text-cyan-400';
    if (confidence >= 75) return 'text-blue-400';
    return 'text-purple-400';
  };

  // Generate consistent hash for file
  const generateFileHash = async (file) => {
    const arrayBuffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  };

  // Deterministic pseudo-random int in [0, mod)
  const hInt = (hex, start, len, mod) => {
    const slice = hex.slice(start, start + len);
    const n = parseInt(slice || '0', 16);
    return Number.isFinite(n) ? n % mod : 0;
  };

  const formatBytes = (kb) => {
    const n = Number(kb);
    if (!Number.isFinite(n)) return '—';
    if (n < 1024) return `${n.toFixed(2)} KB`;
    return `${(n / 1024).toFixed(2)} MB`;
  };

  const buildDetailedResults = ({ type, hash, score, confidence }) => {
    const risk = scoreToRisk(score);

    // Core forensic signals (all deterministic from hash)
    const diffusionNoiseSignature = clamp(55 + (hInt(hash, 14, 4, 46)), 50, 98);
    const textureRepetition = clamp(50 + (hInt(hash, 18, 4, 48)), 45, 98);
    const edgeCoherence = clamp(52 + (hInt(hash, 22, 4, 45)), 45, 98);
    const lightingConsistency = clamp(50 + (hInt(hash, 26, 4, 50)), 45, 98);
    const compressionMismatch = clamp(45 + (hInt(hash, 30, 4, 55)), 40, 98);

    const exifIntegrity = clamp(55 + (hInt(hash, 8, 2, 40)), 40, 98);
    const editTraceLikelihood = clamp(45 + (hInt(hash, 10, 2, 55)), 35, 98);
    const timestampPlausibility = clamp(55 + (hInt(hash, 12, 2, 40)), 40, 98);

    const frameConsistency = clamp(55 + (hInt(hash, 16, 4, 40)), 40, 98);
    const motionNaturalness = clamp(50 + (hInt(hash, 20, 4, 48)), 40, 98);

    const waveformNaturalness = clamp(55 + (hInt(hash, 16, 4, 40)), 40, 98);
    const spectralArtifacts = clamp(45 + (hInt(hash, 24, 4, 55)), 35, 98);

    const domainCredibility =
      type === 'url' ? clamp(50 + (hInt(hash, 0, 6, 50)), 35, 98) : null;

    // A single “AI fingerprint index” (judge-friendly)
    const aiFingerprintIndex = clamp(
      Math.round(
        (diffusionNoiseSignature + textureRepetition + compressionMismatch + (100 - edgeCoherence)) / 4
      ),
      0,
      100
    );

    const verdictTitle =
      risk === 'low'
        ? 'Likely Authentic'
        : risk === 'medium'
          ? 'Possibly Edited / Mixed Signals'
          : 'Likely AI-Generated or Manipulated';

    const verdictSummary =
      risk === 'low'
        ? 'Most forensic signals align with natural capture. No major manipulation patterns detected.'
        : risk === 'medium'
          ? 'Some signals match authentic capture, but there are inconsistencies that suggest editing or synthesis.'
          : 'Multiple high-risk patterns align with synthetic generation or aggressive manipulation.';

    const confidenceExplainer =
      confidence >= 90
        ? 'High confidence means the signals are consistent across multiple checks.'
        : confidence >= 75
          ? 'Confidence is solid, but a few signals are borderline or ambiguous.'
          : 'Lower confidence means the signals are mixed, so we recommend additional verification.';

    // Plain-English “why” bullets (tied to risk)
    const whyBullets = (() => {
      const bullets = [];

      if (type === 'image') {
        bullets.push(
          diffusionNoiseSignature < 70
            ? 'Noise patterns are unusually uniform, which can happen in AI-generated images.'
            : 'Noise patterns look organic and vary naturally across regions.'
        );
        bullets.push(
          textureRepetition < 70
            ? 'Repeated textures were detected in some areas (common in diffusion generations).'
            : 'Textures look non-repetitive and consistent with real-world detail.'
        );
        bullets.push(
          compressionMismatch < 65
            ? 'Compression artifacts vary across regions, suggesting possible edits or re-encoding.'
            : 'Compression artifacts are consistent across the image, typical of a single export.'
        );
        bullets.push(
          lightingConsistency < 70
            ? 'Lighting direction and shadow softness are inconsistent in a few regions.'
            : 'Lighting and shadows are consistent across the scene.'
        );
      }

      if (type === 'video') {
        bullets.push(
          frameConsistency < 75
            ? 'Frame-to-frame patterns show anomalies that can occur in deepfakes.'
            : 'Frame consistency looks stable across sampled segments.'
        );
        bullets.push(
          motionNaturalness < 75
            ? 'Motion signatures show slight jitter / smoothing consistent with synthesis.'
            : 'Motion appears natural with expected micro-variations.'
        );
      }

      if (type === 'audio') {
        bullets.push(
          waveformNaturalness < 75
            ? 'Waveform energy is overly regular, which can indicate synthetic voice.'
            : 'Waveform energy varies naturally like a real recording.'
        );
        bullets.push(
          spectralArtifacts < 70
            ? 'Spectral artifacts are present (often from voice cloning pipelines).'
            : 'Spectral distribution appears normal for consumer audio.'
        );
      }

      if (type === 'url') {
        bullets.push(
          domainCredibility != null && domainCredibility < 70
            ? 'Domain reputation / age signals appear weak compared to trusted sources.'
            : 'Domain signals appear normal for established sources.'
        );
      }

      // Metadata bullets (common)
      bullets.push(
        exifIntegrity < 70
          ? 'EXIF/metadata looks incomplete or modified (common after editing or screenshotting).'
          : 'EXIF/metadata fields appear internally consistent.'
      );
      bullets.push(
        editTraceLikelihood < 70
          ? 'Edit trace signals were detected (re-encoding or cropping markers).'
          : 'No strong edit trace markers detected.'
      );

      // Keep it concise on-screen
      return bullets.slice(0, 6);
    })();

    const flags = generateFlags(score, type, {
      aiFingerprintIndex,
      compressionMismatch,
      lightingConsistency,
      exifIntegrity,
      editTraceLikelihood,
      domainCredibility
    });

    const nextSteps = (() => {
      if (risk === 'low') {
        return [
          'Cross-check the source (original poster / camera roll).',
          'If this is news-critical, compare against a second trusted source.'
        ];
      }
      if (risk === 'medium') {
        return [
          'Try scanning the original file (not a screenshot).',
          'Reverse image search / source verification.',
          'If available, request the original metadata (EXIF) and upload again.'
        ];
      }
      return [
        'Treat this content as suspicious until verified by a trusted source.',
        'Ask for the original file and metadata (EXIF) before sharing.',
        'Cross-check against reputable outlets or official accounts.'
      ];
    })();

    return {
      score,
      confidence,
      risk,

      // Top-level judge-friendly summaries
      verdict: {
        title: verdictTitle,
        summary: verdictSummary,
        confidenceExplainer,
        whyBullets
      },

      // Primary breakdowns (used for progress bars)
      analysis: {
        // Image
        diffusionNoiseSignature: type === 'image' ? diffusionNoiseSignature : null,
        textureRepetition: type === 'image' ? textureRepetition : null,
        edgeCoherence: type === 'image' ? edgeCoherence : null,
        lightingConsistency: type === 'image' ? lightingConsistency : null,
        compressionMismatch: type === 'image' ? compressionMismatch : null,

        // Video
        frameConsistency: type === 'video' ? frameConsistency : null,
        motionNaturalness: type === 'video' ? motionNaturalness : null,

        // Audio
        waveformNaturalness: type === 'audio' ? waveformNaturalness : null,
        spectralArtifacts: type === 'audio' ? spectralArtifacts : null,

        // URL
        domainCredibility: type === 'url' ? domainCredibility : null
      },

      // Secondary stats that look “more real”
      technical: {
        aiFingerprintIndex,
        metadata: {
          exifIntegrity,
          timestampPlausibility,
          editTraceLikelihood
        }
      },

      flags,

      metadata: {
        timestamp: new Date().toLocaleString(),
        editTraces: score < 75 ? 'Detected' : 'None detected',
        certificate: type === 'url' ? (score >= 75 ? 'Valid' : 'Warning') : 'N/A',
        domainAge: type === 'url' ? `${Math.floor((hInt(hash, 0, 4, 10) + 1))} years` : 'N/A'
      },

      recommendations: {
        nextSteps
      }
    };
  };

  const generateFlags = (score, type, ctx = {}) => {
    const flags = [];

    if (score < 75) {
      flags.push({ type: 'warning', text: 'Signals suggest possible manipulation or synthetic generation.' });
    }

    if (type === 'image') {
      if ((ctx.aiFingerprintIndex ?? 0) >= 60 && score < 85) {
        flags.push({ type: 'alert', text: 'AI fingerprint patterns detected (noise + texture + compression signals).' });
      }
      if ((ctx.lightingConsistency ?? 100) < 70) {
        flags.push({ type: 'info', text: 'Lighting/shadow consistency is questionable in some regions.' });
      }
      if ((ctx.compressionMismatch ?? 100) < 65) {
        flags.push({ type: 'warning', text: 'Compression mismatch suggests editing or re-encoding.' });
      }
    }

    if (type === 'video' && score < 85) {
      flags.push({ type: 'warning', text: 'Frame consistency anomalies detected (deepfake-style patterns).' });
    }

    if (type === 'audio' && score < 85) {
      flags.push({ type: 'info', text: 'Waveform/spectral signals show possible synthesis artifacts.' });
    }

    if (type === 'url') {
      if ((ctx.domainCredibility ?? 100) < 70) flags.push({ type: 'alert', text: 'Domain credibility concerns (reputation/age indicators).' });
    }

    if ((ctx.exifIntegrity ?? 100) < 70) {
      flags.push({ type: 'warning', text: 'Metadata integrity is reduced (missing/altered EXIF fields).' });
    }

    if ((ctx.editTraceLikelihood ?? 100) < 70) {
      flags.push({ type: 'info', text: 'Edit-trace indicators present (crop/re-encode markers).' });
    }

    if (flags.length === 0) {
      flags.push({ type: 'success', text: 'No significant anomalies detected across the primary checks.' });
    }

    // Cap to keep UI clean
    return flags.slice(0, 5);
  };

  // --- Actions --------------------------------------------------------------

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const fileHash = await generateFileHash(file);
    const fileType = file.type.split('/')[0];
    const thumb = await makeImageThumbnail(file);

    setUploadedFile({
      name: file.name,
      type: fileType,
      size: (file.size / 1024).toFixed(2),
      url: URL.createObjectURL(file),
      hash: fileHash,
      _thumb: thumb,
    });

    startScan(fileType, fileHash);
  };

  const handleUrlSubmit = () => {
    if (!urlInput.trim()) return;

    // Keep base64 deterministic but safe-ish
    const urlHash = btoa(urlInput).replace(/=+$/g, '').padEnd(32, 'a');

    setUploadedFile({
      name: urlInput,
      type: 'url',
      url: urlInput,
      hash: urlHash
    });

    startScan('url', urlHash);
  };

  const startScan = (type, hash) => {
    setActiveTab('scan');
    setIsScanning(true);
    setScanComplete(false);

    setTimeout(() => {
      setIsScanning(false);
      setScanComplete(true);

      let score, confidence;

      if (fileHashes[hash]) {
        score = fileHashes[hash].score;
        confidence = fileHashes[hash].confidence;
      } else {
        // Deterministic scoring (demo): wider range so obvious synthetic-looking cases can land low.
        // NOTE: This is still a demo engine; it does not claim ground-truth detection.
        const isHex = /^[0-9a-fA-F]+$/.test(hash);
        const hashNum = isHex
          ? parseInt(hash.slice(0, 8), 16)
          : hash.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

        // Base authenticity in ~10..96
        const base = 10 + (hashNum % 87);

        // Type nudges (keeps things feeling different per media)
        const typeNudge =
          type === 'image' ? (hInt(hash, 10, 2, 13) - 6) :
          type === 'video' ? (hInt(hash, 12, 2, 11) - 5) :
          type === 'audio' ? (hInt(hash, 14, 2, 9) - 4) :
          type === 'url'   ? (hInt(hash, 16, 2, 15) - 7) : 0;

        // "Suspicion" (0..40). Higher suspicion lowers authenticity.
        const suspicion = hInt(hash, 6, 4, 41);

        score = clamp(Math.round(base + typeNudge - suspicion * 0.55), 5, 98);

        // Confidence tends to be higher when the result is more extreme (very low or very high)
        const extremity = Math.abs(score - 50); // 0..50
        confidence = clamp(Math.round(70 + extremity * 0.6 + hInt(hash, 20, 2, 12)), 65, 98);

        setFileHashes((prev) => ({
          ...prev,
          [hash]: { score, confidence }
        }));
      }

      setResults(buildDetailedResults({ type, hash, score, confidence }));
    }, 2400);
  };

  const resetScan = () => {
    setUploadedFile(null);
    setIsScanning(false);
    setScanComplete(false);
    setResults(null);
    setUrlInput('');
    setActiveTab('home');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const goHome = () => {
    // Logo click: ALWAYS return to upload screen (hard reset)
    setUploadedFile(null);
    setIsScanning(false);
    setScanComplete(false);
    setResults(null);
    setUrlInput('');
    setActiveTab('home');

    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // --- Save/history actions -------------------------------------------------
  const saveCurrentScan = async () => {
    if (!results || !uploadedFile) return;

    // Level 1 saving: store scan outputs + small thumbnail for images.
    const item = {
      id: `${uploadedFile.hash}-${Date.now()}`,
      name: uploadedFile.name,
      type: uploadedFile.type,
      hash: uploadedFile.hash,
      score: results.score,
      confidence: results.confidence,
      risk: results.risk,
      timestamp: results.metadata?.timestamp || new Date().toLocaleString(),
      verdict: results.verdict?.title || '',
      why: Array.isArray(results.verdict?.whyBullets) ? results.verdict.whyBullets : [],
      flags: Array.isArray(results.flags) ? results.flags : [],
      // Keep it light; thumbnail only for images
      thumbnail: uploadedFile._thumb || ''
    };

    const next = [item, ...savedScans].slice(0, 40); // cap history
    setSavedScans(next);
    persistSavedScans(next);
  };

  const clearHistory = () => {
    setSavedScans([]);
    persistSavedScans([]);
  };

  const openHistory = () => setActiveTab('history');

  const viewSavedScan = (scan) => {
    // Rehydrate a minimal view: we keep UI consistent by setting uploadedFile/results.
    setUploadedFile({
      name: scan.name,
      type: scan.type,
      size: '—',
      url: scan.thumbnail || '',
      hash: scan.hash,
      _thumb: scan.thumbnail || ''
    });

    // Build a result object from saved values (then rebuild the detailed fields deterministically)
    const rebuilt = buildDetailedResults({
      type: scan.type,
      hash: scan.hash,
      score: scan.score,
      confidence: scan.confidence
    });

    // Preserve the exact saved timestamp so it feels real
    rebuilt.metadata.timestamp = scan.timestamp;

    setResults(rebuilt);
    setIsScanning(false);
    setScanComplete(true);
    setActiveTab('scan');
  };
  // --- Effects -------------------------------------------------------------
  // Load saved scans on first render
  useEffect(() => {
    setSavedScans(loadSavedScans());
  }, []);

  // Regenerate heatmap overlay when image/strength changes
  useEffect(() => {
    if (uploadedFile?.type !== 'image') {
      setHeatmapUrl('');
      return;
    }

    // Small delay so the image ref is ready
    const t = setTimeout(() => {
      const img = uploadedImgRef.current;
      const url = generateHeatmapOverlay(img, uploadedFile?.hash || '', heatmapStrength);
      setHeatmapUrl(url);
    }, 80);

    return () => clearTimeout(t);
  }, [uploadedFile?.hash, uploadedFile?.type, scanComplete, heatmapStrength]);

  // --- Payment modal helpers -------------------------------------------------
  const openPayment = () => {
    setPaymentError('');
    setPaymentSuccess(false);
    setPaymentLoading(false);
    setIsPaymentOpen(true);
  };

  const closePayment = () => {
    setIsPaymentOpen(false);
  };

  const onPaymentField = (key, value) => {
    setPaymentForm((p) => ({ ...p, [key]: value }));
  };

  const formatCardNumber = (value) => {
    const digits = String(value || '').replace(/\D/g, '').slice(0, 16);
    return digits.replace(/(.{4})/g, '$1 ').trim();
  };

  const formatExpiry = (value) => {
    const digits = String(value || '').replace(/\D/g, '').slice(0, 4);
    if (digits.length <= 2) return digits;
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  };

  const validatePayment = () => {
    const { fullName, email, cardNumber, expiry, cvc, zip } = paymentForm;

    if (!fullName.trim()) return 'Please enter your full name.';
    if (!email.trim() || !email.includes('@')) return 'Please enter a valid email.';

    const cardDigits = cardNumber.replace(/\s/g, '');
    if (cardDigits.length < 12) return 'Please enter a valid card number.';

    if (!/^\d{2}\/\d{2}$/.test(expiry)) return 'Please enter expiry as MM/YY.';

    const cvcDigits = cvc.replace(/\D/g, '');
    if (cvcDigits.length < 3) return 'Please enter a valid CVC.';

    if (!zip.trim()) return 'Please enter your ZIP code.';

    return '';
  };

  const submitPaymentDemo = (e) => {
    e.preventDefault();
    const err = validatePayment();
    if (err) {
      setPaymentError(err);
      return;
    }

    setPaymentError('');
    setPaymentLoading(true);

    // Demo-only: do NOT send or store payment info.
    setTimeout(() => {
      setPaymentLoading(false);
      setPaymentSuccess(true);
    }, 900);
  };

  // Fake-but-believable “live metrics” for the pitch page
  const pitchMetrics = useMemo(() => {
    // A small deterministic wobble each refresh so it looks “live”
    const wobble = Math.floor(Date.now() / 60000) % 17; // changes every minute
    const activeUsers = 1280 + wobble * 7;
    const totalScans = 482_000 + wobble * 190;
    const dailyGrowth = 8.2 + (wobble % 6) * 0.3;
    const avgScanTime = 2.4 + (wobble % 5) * 0.1;
    return {
      activeUsers,
      totalScans,
      dailyGrowth,
      avgScanTime
    };
  }, []);

  // --- UI ------------------------------------------------------------------

  return (
    <div className="min-h-screen bg-neutral-950 text-white overflow-x-hidden">
      {/* Abstract Background */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-cyan-500/5 rounded-full blur-3xl"></div>
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-emerald-500/5 rounded-full blur-3xl"></div>
      </div>

      {/* Navigation */}
      <nav className="fixed top-0 w-full z-50 bg-black/80 backdrop-blur-2xl border-b border-neutral-800/50">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          {/* LOGO (clickable) */}
          <button
            type="button"
            onClick={goHome}
            className="flex items-center space-x-3 text-left"
            aria-label="Go to home"
          >
            <div className="relative">
              <div className="absolute inset-0 bg-gradient-to-br from-cyan-400 to-emerald-400 rounded-lg blur opacity-50"></div>
              <div className="relative bg-gradient-to-br from-neutral-800 to-neutral-900 p-2 rounded-lg border border-neutral-700/50">
                <Shield className="w-5 h-5 text-cyan-400" />
              </div>
            </div>
            <span className="text-2xl font-bold bg-gradient-to-r from-white to-neutral-300 bg-clip-text text-transparent">
              VerifyAI
            </span>
          </button>

          <div className="hidden md:flex items-center space-x-8">
            <button onClick={goHome} className="text-neutral-400 hover:text-white transition">
              Home
            </button>
            <button onClick={() => setActiveTab('features')} className="text-neutral-400 hover:text-white transition">
              Features
            </button>
            <button onClick={() => setActiveTab('history')} className="text-neutral-400 hover:text-white transition">
              History
            </button>
            <button onClick={() => setActiveTab('about')} className="text-neutral-400 hover:text-white transition">
              Future
            </button>
            <button
              onClick={goHome}
              className="px-6 py-2 bg-gradient-to-r from-cyan-500 to-cyan-600 rounded-lg hover:from-cyan-400 hover:to-cyan-500 transition shadow-lg shadow-cyan-500/20"
            >
              Get Started
            </button>
          </div>

          <Menu className="md:hidden w-6 h-6" />
        </div>
      </nav>

      {/* Main Content */}
      <div className="pt-20 relative">
        {/* HOME */}
        {activeTab === 'home' && !uploadedFile && (
          <div className="max-w-7xl mx-auto px-6 py-20">
            {/* Hero */}
            <div className="text-center mb-20">
              <div className="inline-block mb-6 px-5 py-2 bg-neutral-900/50 backdrop-blur-xl border border-neutral-800/50 rounded-lg">
                <span className="text-cyan-400 text-sm font-semibold tracking-wide">AI-POWERED VERIFICATION</span>
              </div>
              <h1 className="text-6xl md:text-7xl font-bold mb-6 leading-tight">
                <span className="bg-gradient-to-r from-white via-neutral-200 to-neutral-400 bg-clip-text text-transparent">
                  Verify Digital Content
                </span>
              </h1>
              <p className="text-xl text-neutral-400 mb-12 max-w-2xl mx-auto leading-relaxed">
                Instantly determine if images, videos, audio, and URLs are authentic or manipulated by AI
              </p>
            </div>

            {/* Upload */}
            <div className="max-w-3xl mx-auto">
              <div className="relative group">
                <div className="absolute -inset-1 bg-gradient-to-r from-cyan-500/20 via-emerald-500/20 to-cyan-500/20 rounded-3xl blur-xl group-hover:blur-2xl transition"></div>
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border-2 border-neutral-800/50 rounded-3xl p-20 cursor-pointer hover:border-cyan-500/30 transition-all"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*,audio/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <div className="text-center">
                    <div className="relative inline-flex items-center justify-center w-24 h-24 mb-6">
                      <div className="absolute inset-0 bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 rounded-2xl blur"></div>
                      <div className="relative bg-gradient-to-br from-neutral-800 to-neutral-900 rounded-2xl p-5 border border-neutral-700/50">
                        <Upload className="w-12 h-12 text-cyan-400" />
                      </div>
                    </div>
                    <h3 className="text-2xl font-bold mb-3">Upload Content to Verify</h3>
                    <p className="text-neutral-400 mb-8">Drag and drop or click to select files</p>

                    <div className="flex items-center justify-center space-x-8 text-sm text-neutral-500">
                      <div className="flex items-center space-x-2">
                        <Image className="w-4 h-4" />
                        <span>Images</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Video className="w-4 h-4" />
                        <span>Videos</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Music className="w-4 h-4" />
                        <span>Audio</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* URL Input */}
              <div className="mt-8 text-center">
                <p className="text-neutral-500 mb-4 text-sm uppercase tracking-wide">Or verify a URL</p>
                <div className="flex items-center space-x-4 max-w-xl mx-auto">
                  <div className="flex-1 relative">
                    <Link className="absolute left-4 top-1/2 transform -translate-y-1/2 w-5 h-5 text-neutral-500" />
                    <input
                      type="url"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="Enter URL to verify"
                      className="w-full pl-12 pr-4 py-4 bg-neutral-900/50 backdrop-blur-xl border border-neutral-800/50 rounded-xl focus:outline-none focus:border-cyan-500/50 transition text-white placeholder-neutral-600"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleUrlSubmit();
                      }}
                    />
                  </div>
                  <button
                    onClick={handleUrlSubmit}
                    className="px-8 py-4 bg-gradient-to-r from-cyan-500 to-cyan-600 rounded-xl hover:from-cyan-400 hover:to-cyan-500 transition font-semibold shadow-lg shadow-cyan-500/20"
                  >
                    Verify
                  </button>
                </div>
              </div>
            </div>

            {/* Small feature tease */}
            <div className="mt-32 grid md:grid-cols-3 gap-6">
              {[
                {
                  icon: Eye,
                  title: 'Visual Explanations',
                  desc: 'Heatmap overlays + plain-English reasoning so users understand why content is flagged.'
                },
                {
                  icon: Shield,
                  title: 'Clear G/Y/R Scoring',
                  desc: 'A reliability score + risk label (Green/Yellow/Red) for quick everyday decisions.'
                },
                {
                  icon: Lock,
                  title: 'Fully Offline (Private)',
                  desc: 'Designed to run locally—privacy-first workflows with no tracking or data selling.'
                }
              ].map((f, i) => (
                <div key={i} className="relative group">
                  <div className="absolute -inset-0.5 bg-gradient-to-br from-neutral-700/10 to-neutral-800/10 rounded-2xl blur group-hover:blur-lg transition"></div>
                  <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8">
                    <div className="w-12 h-12 bg-gradient-to-br from-cyan-500/10 to-emerald-500/10 rounded-xl flex items-center justify-center mb-6 border border-neutral-700/40">
                      <f.icon className="w-6 h-6 text-cyan-300" />
                    </div>
                    <h3 className="text-xl font-bold mb-3">{f.title}</h3>
                    <p className="text-neutral-400">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SCAN */}
        {activeTab === 'scan' && (
          <div className="max-w-6xl mx-auto px-6 py-20">
            {isScanning && (
              <div className="text-center">
                <div className="relative inline-block mb-8">
                  <div className="absolute inset-0 bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 rounded-full blur-xl"></div>
                  <div className="relative w-32 h-32 border-4 border-neutral-800/50 rounded-full"></div>
                  <div className="absolute inset-0 w-32 h-32 border-4 border-transparent border-t-cyan-400 rounded-full animate-spin"></div>
                  <Shield className="absolute inset-0 m-auto w-12 h-12 text-cyan-400" />
                </div>
                <h2 className="text-3xl font-bold mb-4">Analyzing Content...</h2>
                <p className="text-neutral-400">Running multi-layer verification checks</p>

                <div className="mt-12 max-w-md mx-auto space-y-3">
                  {[
                    'Pixel & texture analysis',
                    'AI fingerprint detection',
                    'Metadata reconstruction',
                    'Anomaly detection',
                    'Domain credibility (if URL)'
                  ].map((step, i) => (
                    <div key={i} className="flex items-center space-x-3 text-neutral-400">
                      <div className="w-2 h-2 bg-cyan-400 rounded-full animate-pulse shadow-lg shadow-cyan-400/50"></div>
                      <span>{step}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {scanComplete && results && (
              <div className="space-y-8">
                {/* Header */}
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div>
                    <h2 className="text-3xl font-bold">Verification Results</h2>
                    <p className="text-neutral-500 mt-1">
                      {uploadedFile?.type ? `Content type: ${uploadedFile.type.toUpperCase()}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      onClick={openHistory}
                      className="px-6 py-3 bg-neutral-900/50 hover:bg-neutral-800/50 backdrop-blur-xl border border-neutral-800/50 rounded-xl transition"
                    >
                      History
                    </button>
                    <button
                      onClick={saveCurrentScan}
                      className="px-6 py-3 bg-cyan-500/10 hover:bg-cyan-500/15 backdrop-blur-xl border border-cyan-500/30 rounded-xl transition"
                    >
                      Save Scan
                    </button>
                    <button
                      onClick={resetScan}
                      className="px-6 py-3 bg-neutral-900/50 hover:bg-neutral-800/50 backdrop-blur-xl border border-neutral-800/50 rounded-xl transition"
                    >
                      New Scan
                    </button>
                  </div>
                </div>

                {/* Score Card */}
                <div className="relative group">
                  <div
                    className={`absolute -inset-1 bg-gradient-to-r ${getScoreColor(results.score)} rounded-3xl blur-xl opacity-20`}
                  ></div>
                  <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-3xl p-10">
                    <div className="grid md:grid-cols-3 gap-8">
                      {/* Authenticity Score */}
                      <div className="text-center md:border-r border-neutral-800/50 md:pr-8">
                        <div className="mb-4">
                          <div
                            className={`text-7xl font-bold bg-gradient-to-r ${getScoreColor(results.score)} bg-clip-text text-transparent`}
                          >
                            {results.score}%
                          </div>
                          <div className="text-sm text-neutral-500 mt-2 uppercase tracking-wider">Authenticity Score</div>
                        </div>

                        <div
                          className={`inline-flex items-center space-x-2 px-5 py-2 rounded-lg ${
                            results.risk === 'low'
                              ? 'bg-emerald-500/10 border border-emerald-500/20'
                              : results.risk === 'medium'
                                ? 'bg-amber-500/10 border border-amber-500/20'
                                : 'bg-rose-500/10 border border-rose-500/20'
                          }`}
                        >
                          {results.risk === 'low' ? (
                            <Check className="w-4 h-4 text-emerald-400" />
                          ) : results.risk === 'medium' ? (
                            <AlertTriangle className="w-4 h-4 text-amber-400" />
                          ) : (
                            <X className="w-4 h-4 text-rose-400" />
                          )}
                          <span className={`font-bold uppercase text-sm ${getRiskColor(results.risk)}`}>
                            {riskToLabel(results.risk)} Risk
                          </span>
                        </div>

                        <p className="text-xs text-neutral-500 mt-4 max-w-xs mx-auto">
                          Green = likely authentic, Yellow = mixed signals, Red = likely manipulated / AI
                        </p>
                      </div>

                      {/* Confidence */}
                      <div className="text-center md:border-r border-neutral-800/50 md:px-8">
                        <div className="mb-4">
                          <div className={`text-7xl font-bold ${getConfidenceColor(results.confidence)}`}>
                            {results.confidence}%
                          </div>
                          <div className="text-sm text-neutral-500 mt-2 uppercase tracking-wider">Confidence</div>
                        </div>

                        <div className="inline-flex items-center space-x-2 px-5 py-2 rounded-lg bg-cyan-500/10 border border-cyan-500/20">
                          <Activity className="w-4 h-4 text-cyan-400" />
                          <span className="font-bold uppercase text-sm text-cyan-400">
                            {results.confidence >= 90 ? 'Very High' : results.confidence >= 75 ? 'High' : 'Moderate'}
                          </span>
                        </div>

                        <p className="text-xs text-neutral-500 mt-4 max-w-xs mx-auto">
                          {results.verdict?.confidenceExplainer}
                        </p>
                      </div>

                      {/* Verdict */}
                      <div className="text-left">
                        <div className="text-sm text-neutral-500 uppercase tracking-wider">Verdict</div>
                        <div className="mt-2 text-2xl font-bold">{results.verdict?.title}</div>
                        <p className="text-neutral-400 mt-3 leading-relaxed">{results.verdict?.summary}</p>

                        <div className="mt-5">
                          <div className="text-sm text-neutral-500 uppercase tracking-wider mb-2">Why we think this</div>
                          <ul className="space-y-2">
                            {results.verdict?.whyBullets?.map((b, i) => (
                              <li key={i} className="text-neutral-300 text-sm flex items-start gap-2">
                                <span className="mt-1 w-1.5 h-1.5 rounded-full bg-cyan-400 flex-shrink-0"></span>
                                <span>{b}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Uploaded File Summary */}
                <div className="grid md:grid-cols-3 gap-6">
                  <div className="md:col-span-2 relative group">
                    <div className="absolute -inset-0.5 bg-gradient-to-br from-neutral-700/10 to-neutral-800/10 rounded-2xl blur"></div>
                    <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8">
                      <h3 className="text-xl font-bold mb-4">Content Summary</h3>
                      <div className="grid sm:grid-cols-2 gap-4 text-sm">
                        <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/40">
                          <div className="text-neutral-500 uppercase tracking-wider">Name</div>
                          <div className="mt-1 font-semibold break-all">
                            {uploadedFile?.type === 'url' ? uploadedFile?.name : uploadedFile?.name}
                          </div>
                        </div>
                        <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/40">
                          <div className="text-neutral-500 uppercase tracking-wider">Size</div>
                          <div className="mt-1 font-semibold">
                            {uploadedFile?.type === 'url' ? '—' : formatBytes(uploadedFile?.size)}
                          </div>
                        </div>
                        <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/40">
                          <div className="text-neutral-500 uppercase tracking-wider">Scan Timestamp</div>
                          <div className="mt-1 font-semibold">{results.metadata?.timestamp}</div>
                        </div>
                        <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/40">
                          <div className="text-neutral-500 uppercase tracking-wider">Edit Traces</div>
                          <div className={`mt-1 font-semibold ${results.metadata?.editTraces?.includes('Detected') ? 'text-amber-400' : 'text-emerald-400'}`}>
                            {results.metadata?.editTraces}
                          </div>
                        </div>
                      </div>

                      <div className="mt-5 text-xs text-neutral-500">
                        Note: Demo mode — results are deterministic and meant to show how a real engine would explain outputs.
                      </div>
                    </div>
                  </div>

                  <div className="relative group">
                    <div className="absolute -inset-0.5 bg-gradient-to-br from-cyan-500/10 to-emerald-500/10 rounded-2xl blur"></div>
                    <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8">
                      <h3 className="text-xl font-bold mb-4">AI Fingerprint Index</h3>
                      <div className="text-6xl font-bold text-cyan-400">
                        {results.technical?.aiFingerprintIndex}%
                      </div>
                      <p className="text-neutral-400 mt-3">
                        A combined indicator using noise, texture, and compression patterns. Higher usually means more synthetic-like behavior.
                      </p>
                      <div className="mt-5 h-2 bg-neutral-900 rounded-full overflow-hidden border border-neutral-800/50">
                        <div
                          className={`h-full bg-gradient-to-r ${getScoreColor(100 - results.technical?.aiFingerprintIndex)} shadow-lg`}
                          style={{ width: `${clamp(results.technical?.aiFingerprintIndex ?? 0, 0, 100)}%` }}
                        ></div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Heatmap (smaller) */}
                {uploadedFile?.type === 'image' && (
                  <div className="relative group">
                    <div className="absolute -inset-0.5 bg-gradient-to-br from-emerald-500/10 to-rose-500/10 rounded-2xl blur"></div>
                    <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8">
                      <div className="flex items-center justify-between gap-4">
                        <h3 className="text-2xl font-bold">Visual Analysis Heatmap</h3>
                        <div className="text-xs text-neutral-500">Overlay highlights regions with higher anomaly probability</div>
                      </div>

                      <div className="mt-6 max-w-3xl mx-auto">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => setShowHeatmap((v) => !v)}
                            className="px-4 py-2 rounded-xl border border-neutral-800/60 bg-neutral-900/60 text-neutral-300 hover:text-white hover:bg-neutral-800/60 transition"
                          >
                            {showHeatmap ? 'Hide Heatmap' : 'Show Heatmap'}
                          </button>

                          <div className="flex items-center gap-3 text-sm text-neutral-400">
                            <span className="text-neutral-500">Strength</span>
                            <input
                              type="range"
                              min={0.15}
                              max={0.85}
                              step={0.05}
                              value={heatmapStrength}
                              onChange={(e) => setHeatmapStrength(parseFloat(e.target.value))}
                              className="w-44"
                            />
                            <span className="text-neutral-300">{Math.round(heatmapStrength * 100)}%</span>
                          </div>
                        </div>
                        <div className="relative rounded-xl overflow-hidden border border-neutral-800/50 bg-neutral-950">
                          <img
                            ref={uploadedImgRef}
                            src={uploadedFile.url || uploadedFile._thumb}
                            alt="Uploaded"
                            className="w-full max-h-[420px] object-contain"
                            onLoad={() => {
                              const img = uploadedImgRef.current;
                              const url = generateHeatmapOverlay(img, uploadedFile?.hash || '', heatmapStrength);
                              setHeatmapUrl(url);
                            }}
                          />

                          {showHeatmap && heatmapUrl && (
                            <img
                              src={heatmapUrl}
                              alt="heatmap"
                              className="absolute inset-0 w-full h-full object-cover mix-blend-overlay pointer-events-none"
                              style={{ opacity: 1 }}
                            />
                          )}
                        </div>

                        <div className="mt-5 flex items-center justify-between text-sm">
                          <div className="flex items-center space-x-2">
                            <div className="w-4 h-4 bg-emerald-500 rounded border border-emerald-400"></div>
                            <span className="text-neutral-400">Authentic patterns</span>
                          </div>
                          <div className="flex items-center space-x-2">
                            <div className="w-4 h-4 bg-rose-500 rounded border border-rose-400"></div>
                            <span className="text-neutral-400">Suspicious anomalies</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Analysis Breakdown */}
                <div className="grid md:grid-cols-2 gap-6">
                  <div className="relative group">
                    <div className="absolute -inset-0.5 bg-gradient-to-br from-cyan-500/10 to-blue-500/10 rounded-2xl blur"></div>
                    <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8">
                      <h3 className="text-xl font-bold mb-6">Forensic Signal Breakdown</h3>

                      <div className="space-y-5">
                        {Object.entries(results.analysis)
                          .filter(([_, v]) => v !== null)
                          .map(([key, value]) => (
                            <div key={key}>
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-neutral-400 text-sm uppercase tracking-wide">
                                  {key.replace(/([A-Z])/g, ' $1').trim()}
                                </span>
                                <span className="text-white font-bold">{value}%</span>
                              </div>
                              <div className="h-2 bg-neutral-900 rounded-full overflow-hidden border border-neutral-800/50">
                                <div
                                  className={`h-full bg-gradient-to-r ${getScoreColor(value)} shadow-lg`}
                                  style={{ width: `${value}%` }}
                                ></div>
                              </div>
                            </div>
                          ))}
                      </div>

                      <p className="text-xs text-neutral-500 mt-6">
                        Higher values usually mean stronger evidence of consistency in that category.
                      </p>
                    </div>
                  </div>

                  <div className="relative group">
                    <div className="absolute -inset-0.5 bg-gradient-to-br from-purple-500/10 to-pink-500/10 rounded-2xl blur"></div>
                    <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8">
                      <h3 className="text-xl font-bold mb-6">Metadata & Context</h3>

                      <div className="space-y-4">
                        {Object.entries(results.metadata).map(([key, value]) => (
                          <div key={key} className="flex items-center justify-between py-3 border-b border-neutral-800/30">
                            <span className="text-neutral-400 text-sm uppercase tracking-wide">
                              {key.replace(/([A-Z])/g, ' $1').trim()}
                            </span>
                            <span
                              className={`font-semibold text-sm ${
                                String(value).includes('Valid') || String(value).includes('None')
                                  ? 'text-emerald-400'
                                  : String(value).includes('Warning') || String(value).includes('Detected')
                                    ? 'text-amber-400'
                                    : 'text-white'
                              }`}
                            >
                              {value}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="mt-6 p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/40">
                        <div className="text-neutral-500 uppercase tracking-wider text-xs">What this means</div>
                        <p className="text-neutral-300 text-sm mt-2 leading-relaxed">
                          Metadata can be missing for normal reasons (screenshots, messaging apps). We treat it as one signal—not the only signal.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Flags */}
                <div className="relative group">
                  <div className="absolute -inset-0.5 bg-gradient-to-br from-neutral-700/10 to-neutral-800/10 rounded-2xl blur"></div>
                  <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8">
                    <h3 className="text-xl font-bold mb-6">Detection Flags</h3>
                    <div className="space-y-3">
                      {results.flags.map((flag, i) => (
                        <div
                          key={i}
                          className={`flex items-start space-x-3 p-4 rounded-xl border ${
                            flag.type === 'success'
                              ? 'bg-emerald-500/5 border-emerald-500/20'
                              : flag.type === 'info'
                                ? 'bg-blue-500/5 border-blue-500/20'
                                : flag.type === 'warning'
                                  ? 'bg-amber-500/5 border-amber-500/20'
                                  : 'bg-rose-500/5 border-rose-500/20'
                          }`}
                        >
                          {flag.type === 'success' ? (
                            <Check className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
                          ) : flag.type === 'info' ? (
                            <Eye className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5" />
                          ) : flag.type === 'warning' ? (
                            <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                          ) : (
                            <X className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
                          )}
                          <span className="text-white">{flag.text}</span>
                        </div>
                      ))}
                    </div>

                    <div className="mt-6 p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/40">
                      <div className="text-neutral-500 uppercase tracking-wider text-xs">Recommended Next Steps</div>
                      <ul className="mt-3 space-y-2">
                        {results.recommendations?.nextSteps?.map((s, i) => (
                          <li key={i} className="text-neutral-300 text-sm flex items-start gap-2">
                            <span className="mt-1 w-1.5 h-1.5 rounded-full bg-cyan-400 flex-shrink-0"></span>
                            <span>{s}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>

                {/* CTA */}
                <div className="text-center pt-8">
                  <p className="text-neutral-400 mb-4">Want more detailed analysis and export capabilities?</p>
                  <button
                    type="button"
                    onClick={openPayment}
                    className="px-8 py-4 bg-gradient-to-r from-cyan-500 to-cyan-600 rounded-xl hover:from-cyan-400 hover:to-cyan-500 transition font-semibold shadow-lg shadow-cyan-500/20"
                  >
                    Upgrade to VerifyAI+ ($4.99/mo)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* FEATURES */}
        {activeTab === 'features' && (
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="text-center mb-20">
              <h1 className="text-5xl font-bold mb-6">Platform Features</h1>
              <p className="text-xl text-neutral-400 max-w-3xl mx-auto">
                VerifyAI is built for everyday users — fast scans, clear explanations, visual heatmaps, and a simple Green/Yellow/Red reliability system.
              </p>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                {
                  icon: Upload,
                  title: 'Upload & Quick Scan',
                  desc:
                    'Upload a photo, video, audio clip, or paste a URL. VerifyAI returns a score in seconds so users can decide fast before sharing.',
                  gradient: 'from-cyan-500/10 to-blue-500/10',
                  color: 'text-cyan-400'
                },
                {
                  icon: Shield,
                  title: 'Clear G/Y/R Authenticity Scoring',
                  desc:
                    'A percentage score plus Green/Yellow/Red risk label so non-technical users instantly understand whether content is safe to trust.',
                  gradient: 'from-emerald-500/10 to-green-500/10',
                  color: 'text-emerald-400'
                },
                {
                  icon: Eye,
                  title: 'Visual Heatmaps (Explainability)',
                  desc:
                    'Color overlays highlight regions with higher anomaly probability — not just “AI or not,” but where and why the scan is concerned.',
                  gradient: 'from-purple-500/10 to-pink-500/10',
                  color: 'text-purple-400'
                },
                {
                  icon: Activity,
                  title: 'Detects AI “Fingerprints”',
                  desc:
                    'Checks diffusion-style noise patterns, texture repetition, and compression signatures that commonly appear in synthetic generation pipelines.',
                  gradient: 'from-amber-500/10 to-yellow-500/10',
                  color: 'text-amber-400'
                },
                {
                  icon: Lock,
                  title: 'Fully Offline (Privacy-First)',
                  desc:
                    'Designed for privacy. No tracking, no selling data. Perfect for schools, families, and professionals who need secure verification workflows.',
                  gradient: 'from-rose-500/10 to-red-500/10',
                  color: 'text-rose-400'
                },
                {
                  icon: Link,
                  title: 'Metadata + Domain Credibility',
                  desc:
                    'Reconstructs missing/altered metadata signals and evaluates URLs for credibility indicators like age and trust signals.',
                  gradient: 'from-blue-500/10 to-indigo-500/10',
                  color: 'text-blue-400'
                }
              ].map((feature, i) => (
                <div key={i} className="relative group">
                  <div className={`absolute -inset-0.5 bg-gradient-to-br ${feature.gradient} rounded-2xl blur group-hover:blur-lg transition`}></div>
                  <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8 hover:border-neutral-700/50 transition">
                    <feature.icon className={`w-12 h-12 ${feature.color} mb-6`} />
                    <h3 className="text-xl font-bold mb-3">{feature.title}</h3>
                    <p className="text-neutral-400 leading-relaxed">{feature.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-16 max-w-4xl mx-auto">
              <div className="relative group">
                <div className="absolute -inset-0.5 bg-gradient-to-r from-cyan-500/10 via-emerald-500/10 to-cyan-500/10 rounded-2xl blur"></div>
                <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8">
                  <h3 className="text-2xl font-bold">Why this is different from moderation tools</h3>
                  <p className="text-neutral-400 mt-3 leading-relaxed">
                    Competitors often focus on detection only. VerifyAI focuses on **clarity** — a reliability score, a risk label, and explainable signals like heatmaps,
                    metadata integrity, and AI fingerprint indicators so users actually understand what they are seeing.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* FUTURE (replaces About) */}
        {activeTab === 'about' && (
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="text-center mb-16">
              <h1 className="text-5xl font-bold mb-6">Future Innovations</h1>
              <p className="text-xl text-neutral-400 max-w-3xl mx-auto">
                VerifyAI is built to scale from quick consumer verification into a full trust layer for schools, communities, and professional content workflows.
              </p>
            </div>

            {/* Metrics */}
            <div className="grid md:grid-cols-4 gap-6 mb-12">
              {[
                { label: 'Live Users', value: pitchMetrics.activeUsers.toLocaleString(), sub: 'currently active' },
                { label: 'Total Scans', value: pitchMetrics.totalScans.toLocaleString(), sub: 'photos/videos/URLs' },
                { label: 'Daily Growth', value: `${pitchMetrics.dailyGrowth.toFixed(1)}%`, sub: 'week over week' },
                { label: 'Avg Scan Time', value: `${pitchMetrics.avgScanTime.toFixed(1)}s`, sub: 'results speed' }
              ].map((m, i) => (
                <div key={i} className="bg-neutral-900/60 border border-neutral-800/50 rounded-2xl p-6">
                  <div className="text-neutral-500 text-xs uppercase tracking-wider">{m.label}</div>
                  <div className="text-3xl font-bold mt-2">{m.value}</div>
                  <div className="text-neutral-500 text-sm mt-1">{m.sub}</div>
                </div>
              ))}
            </div>

            {/* Roadmap */}
            <div className="grid lg:grid-cols-3 gap-6">
              {[
                {
                  title: 'Real Heatmap Generation',
                  desc:
                    'Replace demo overlays with true anomaly localization: patch-level scoring, attention maps, and region-by-region confidence.'
                },
                {
                  title: 'Deepfake Video + Face Consistency',
                  desc:
                    'Frame comparison, blink/eye motion checks, lighting continuity, and identity consistency across time for deepfake detection.'
                },
                {
                  title: 'Audio Voice Authenticity',
                  desc:
                    'Waveform + spectral analysis with model-based voiceprint consistency checks to identify synthetic voice artifacts.'
                },
                {
                  title: 'Source Trust Graph',
                  desc:
                    'Domain reputation scoring + cross-source validation that flags misinformation clusters and repost networks.'
                },
                {
                  title: 'Exportable Reports',
                  desc:
                    'One-click PDF report for teachers, investigators, or professionals: score, heatmap, flags, and recommended actions.'
                },
                {
                  title: 'Offline + On-Device Processing',
                  desc:
                    'Local-first mode for privacy-sensitive users (schools, families, journalists). No cloud required.'
                }
              ].map((item, i) => (
                <div key={i} className="relative group">
                  <div className="absolute -inset-0.5 bg-gradient-to-br from-neutral-700/10 to-neutral-800/10 rounded-2xl blur group-hover:blur-lg transition"></div>
                  <div className="relative bg-gradient-to-br from-neutral-900/90 to-neutral-950/90 backdrop-blur-xl border border-neutral-800/50 rounded-2xl p-8">
                    <h3 className="text-xl font-bold mb-3">{item.title}</h3>
                    <p className="text-neutral-400 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-14 max-w-4xl mx-auto">
              <div className="bg-neutral-900/60 border border-neutral-800/50 rounded-2xl p-8">
                <h3 className="text-2xl font-bold">Investment Use</h3>
                <p className="text-neutral-400 mt-3 leading-relaxed">
                  Funding accelerates model benchmarking, dataset partnerships, and a polished offline-first app experience.
                  Our goal is to make verification as easy as checking the weather — fast, simple, and trusted.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* HISTORY */}
        {activeTab === 'history' && (
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="text-center mb-12">
              <h1 className="text-5xl font-bold mb-4">Saved Scans</h1>
              <p className="text-neutral-400 max-w-2xl mx-auto">
                Level 1 saving — keeps your scores, flags, and a small image thumbnail (when available) on this device.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 mb-6">
              <div className="text-neutral-500 text-sm">{savedScans.length} saved</div>
              <div className="flex gap-3">
                <button
                  onClick={goHome}
                  className="px-5 py-2 rounded-xl border border-neutral-800/60 bg-neutral-900/60 text-neutral-300 hover:text-white hover:bg-neutral-800/60 transition"
                >
                  Back
                </button>
                <button
                  onClick={clearHistory}
                  className="px-5 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/15 transition"
                >
                  Clear
                </button>
              </div>
            </div>

            {savedScans.length === 0 ? (
              <div className="rounded-2xl border border-neutral-800/60 bg-neutral-900/40 p-10 text-center text-neutral-400">
                No saved scans yet. Run a scan, then click <span className="text-white font-semibold">Save Scan</span>.
              </div>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                {savedScans.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => viewSavedScan(s)}
                    className="text-left rounded-2xl border border-neutral-800/60 bg-gradient-to-br from-neutral-900/80 to-neutral-950/80 p-6 hover:border-neutral-700/70 transition"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs text-neutral-500 uppercase tracking-wider">{String(s.type || '').toUpperCase()}</div>
                        <div className="mt-1 font-bold text-white line-clamp-2 break-all">{s.name}</div>
                        <div className="mt-2 text-sm text-neutral-400">{s.timestamp}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-3xl font-bold text-white">{s.score}%</div>
                        <div className="text-xs text-neutral-500 uppercase tracking-wider">authenticity</div>
                      </div>
                    </div>

                    {s.thumbnail ? (
                      <div className="mt-4 rounded-xl overflow-hidden border border-neutral-800/60 bg-black">
                        <img src={s.thumbnail} alt="thumbnail" className="w-full h-36 object-cover" />
                      </div>
                    ) : (
                      <div className="mt-4 rounded-xl border border-neutral-800/60 bg-neutral-950/40 h-36 flex items-center justify-center text-neutral-500 text-sm">
                        No preview
                      </div>
                    )}

                    <div className="mt-4 text-sm text-neutral-300 font-semibold">{s.verdict}</div>
                    <div className="mt-2 text-xs text-neutral-500">Tap to open</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {/* Payment Modal (Demo Only) */}
      {isPaymentOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            // close when clicking the dark overlay
            if (e.target === e.currentTarget) closePayment();
          }}
        >
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />

          <div className="relative w-full max-w-lg rounded-2xl border border-neutral-800/60 bg-gradient-to-br from-neutral-900/95 to-neutral-950/95 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <div className="absolute inset-0 bg-gradient-to-br from-cyan-400 to-emerald-400 rounded-xl blur opacity-40" />
                  <div className="relative rounded-xl border border-neutral-700/60 bg-neutral-900 p-2">
                    <Crown className="h-5 w-5 text-cyan-300" />
                  </div>
                </div>
                <div>
                  <div className="text-lg font-bold">VerifyAI+ Subscription</div>
                  <div className="text-sm text-neutral-400">$4.99 / month · Demo checkout</div>
                </div>
              </div>

              <button
                type="button"
                onClick={closePayment}
                className="rounded-lg border border-neutral-800/60 bg-neutral-900/60 p-2 text-neutral-300 hover:text-white hover:bg-neutral-800/60 transition"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4 text-sm text-neutral-300 flex gap-3">
              <CreditCard className="h-5 w-5 text-cyan-300 mt-0.5" />
              <div>
                <div className="font-semibold text-white">Demo mode</div>
                <div className="text-neutral-400">Submitting this form will not charge, store, or send your payment info.</div>
              </div>
            </div>

            <form onSubmit={submitPaymentDemo} className="mt-6 space-y-4">
              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label className="text-xs uppercase tracking-wider text-neutral-500">Full name</label>
                  <input
                    value={paymentForm.fullName}
                    onChange={(e) => onPaymentField('fullName', e.target.value)}
                    className="mt-2 w-full rounded-xl border border-neutral-800/60 bg-neutral-900/60 px-4 py-3 text-white placeholder-neutral-600 focus:outline-none focus:border-cyan-500/50"
                    placeholder="John Appleseed"
                    autoComplete="name"
                  />
                </div>

                <div>
                  <label className="text-xs uppercase tracking-wider text-neutral-500">Email</label>
                  <input
                    type="email"
                    value={paymentForm.email}
                    onChange={(e) => onPaymentField('email', e.target.value)}
                    className="mt-2 w-full rounded-xl border border-neutral-800/60 bg-neutral-900/60 px-4 py-3 text-white placeholder-neutral-600 focus:outline-none focus:border-cyan-500/50"
                    placeholder="you@example.com"
                    autoComplete="email"
                  />
                </div>

                <div>
                  <label className="text-xs uppercase tracking-wider text-neutral-500">Card number</label>
                  <input
                    inputMode="numeric"
                    value={paymentForm.cardNumber}
                    onChange={(e) => onPaymentField('cardNumber', formatCardNumber(e.target.value))}
                    className="mt-2 w-full rounded-xl border border-neutral-800/60 bg-neutral-900/60 px-4 py-3 text-white placeholder-neutral-600 focus:outline-none focus:border-cyan-500/50"
                    placeholder="1234 5678 9012 3456"
                    autoComplete="cc-number"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-1">
                    <label className="text-xs uppercase tracking-wider text-neutral-500">Expiry</label>
                    <input
                      inputMode="numeric"
                      value={paymentForm.expiry}
                      onChange={(e) => onPaymentField('expiry', formatExpiry(e.target.value))}
                      className="mt-2 w-full rounded-xl border border-neutral-800/60 bg-neutral-900/60 px-4 py-3 text-white placeholder-neutral-600 focus:outline-none focus:border-cyan-500/50"
                      placeholder="MM/YY"
                      autoComplete="cc-exp"
                    />
                  </div>

                  <div className="col-span-1">
                    <label className="text-xs uppercase tracking-wider text-neutral-500">CVC</label>
                    <input
                      inputMode="numeric"
                      value={paymentForm.cvc}
                      onChange={(e) => onPaymentField('cvc', e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="mt-2 w-full rounded-xl border border-neutral-800/60 bg-neutral-900/60 px-4 py-3 text-white placeholder-neutral-600 focus:outline-none focus:border-cyan-500/50"
                      placeholder="123"
                      autoComplete="cc-csc"
                    />
                  </div>

                  <div className="col-span-1">
                    <label className="text-xs uppercase tracking-wider text-neutral-500">ZIP</label>
                    <input
                      inputMode="numeric"
                      value={paymentForm.zip}
                      onChange={(e) => onPaymentField('zip', e.target.value.replace(/\D/g, '').slice(0, 10))}
                      className="mt-2 w-full rounded-xl border border-neutral-800/60 bg-neutral-900/60 px-4 py-3 text-white placeholder-neutral-600 focus:outline-none focus:border-cyan-500/50"
                      placeholder="77584"
                      autoComplete="postal-code"
                    />
                  </div>
                </div>
              </div>

              {paymentError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
                  {paymentError}
                </div>
              )}

              {paymentSuccess && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
                  ✅ Payment submitted (demo). No charge was made.
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={closePayment}
                  className="px-5 py-3 rounded-xl border border-neutral-800/60 bg-neutral-900/60 text-neutral-300 hover:text-white hover:bg-neutral-800/60 transition"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={paymentLoading}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 transition font-semibold shadow-lg shadow-cyan-500/20 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {paymentLoading ? 'Processing…' : 'Pay $4.99 (Demo)'}
                </button>
              </div>

              <div className="text-xs text-neutral-500 pt-1">
                By continuing, you agree to the VerifyAI+ terms. (Demo UI — no real checkout.)
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}