import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Camera, CameraOff, ScanBarcode, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

interface BarcodeScannerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScan: (code: string) => void;
  title?: string;
  description?: string;
  placeholder?: string;
}

function getBarcodeDetectorCtor(): BarcodeDetectorCtor | null {
  if (typeof window === "undefined") return null;
  const maybe = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return typeof maybe === "function" ? maybe : null;
}

export function BarcodeScannerModal({
  open,
  onOpenChange,
  onScan,
  title = "Scan product barcode",
  description = "Point your camera at a Code 128 label, or type / scan with a handheld USB reader below.",
  placeholder = "e.g. ZG-DHK-0001",
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  const [manualCode, setManualCode] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [detectorSupported] = useState<boolean>(() => Boolean(getBarcodeDetectorCtor()));

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraError(null);
      setManualCode("");
      return;
    }
    const focusTimer = window.setTimeout(() => manualInputRef.current?.focus(), 100);
    return () => {
      window.clearTimeout(focusTimer);
      stopCamera();
    };
  }, [open, stopCamera]);

  const startCamera = async () => {
    setCameraError(null);
    const Detector = getBarcodeDetectorCtor();
    if (!Detector) {
      setCameraError(
        "Live camera barcode decoding is not supported in this browser. Use Chrome/Edge or enter/scan the SKU below."
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access is unavailable in this browser context.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) {
        stopCamera();
        return;
      }
      video.srcObject = stream;
      await video.play();
      setCameraActive(true);

      const detector = new Detector({
        formats: ["code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code"],
      });

      let scanning = true;
      const tick = async () => {
        if (!scanning || !videoRef.current || !streamRef.current) return;
        if (videoRef.current.readyState >= 2) {
          try {
            const results = await detector.detect(videoRef.current);
            const value = results.find((r) => typeof r.rawValue === "string" && r.rawValue.trim())?.rawValue?.trim();
            if (value) {
              scanning = false;
              stopCamera();
              onScan(value);
              onOpenChange(false);
              return;
            }
          } catch {
            // Continue scanning next frame
          }
        }
        rafRef.current = window.requestAnimationFrame(() => {
          void tick();
        });
      };

      rafRef.current = window.requestAnimationFrame(() => {
        void tick();
      });
    } catch (err) {
      stopCamera();
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setCameraError("Camera permission was denied. Allow access or type/scan the SKU below.");
      } else {
        setCameraError("Could not start camera. Make sure a camera is connected or enter the SKU below.");
      }
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    stopCamera();
    onScan(cleaned);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        side="center"
        data-testid="barcode-scanner-modal"
        className="w-[calc(100%-1.5rem)] max-w-md rounded-2xl border border-line bg-paper p-6 shadow-[0_24px_70px_rgba(14,24,40,0.26)]"
      >
        <div className="flex items-center gap-3 pr-8">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-cream text-navy">
            <ScanBarcode className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <div>
            <DialogTitle className="font-sans text-[18px] font-bold tracking-[-0.02em] text-navy-deep">
              {title}
            </DialogTitle>
            <DialogDescription className="mt-0.5 font-sans text-[12px] text-secondary">
              {description}
            </DialogDescription>
          </div>
        </div>

        {/* Camera viewfinder */}
        <div className="mt-5 overflow-hidden rounded-xl border border-line bg-charcoal">
          <div className="relative flex aspect-[16/10] items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={cameraActive ? "h-full w-full object-cover" : "hidden"}
            />

            {cameraActive && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-8 top-1/2 h-20 -translate-y-1/2 rounded-lg border-2 border-gold shadow-[0_0_0_9999px_rgba(14,24,40,0.38)]"
              />
            )}

            {!cameraActive && (
              <div className="px-6 text-center text-on-dark">
                <Camera className="mx-auto h-7 w-7 text-gold" strokeWidth={1.6} aria-hidden="true" />
                <p className="mt-2.5 font-sans text-[13px] font-medium text-surface">
                  {detectorSupported
                    ? "Camera scanner ready"
                    : "Use manual / USB handheld scanner"}
                </p>
                <p className="mt-1 font-sans text-[11.5px] text-on-dark-muted">
                  {detectorSupported
                    ? "Start the camera to scan Code 128, EAN, UPC, or QR labels automatically."
                    : "Type a SKU code or plug in any USB/Bluetooth barcode reader."}
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center justify-center border-t border-surface/10 bg-charcoal/95 px-4 py-2.5">
            {cameraActive ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={stopCamera}
                className="border-surface/25 bg-surface/10 text-surface hover:bg-surface/20"
              >
                <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
                Stop camera
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void startCamera()}
                disabled={!detectorSupported}
                data-testid="barcode-start-camera-btn"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                Start camera scan
              </Button>
            )}
          </div>
        </div>

        {cameraError && (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 font-sans text-xs text-danger"
          >
            {cameraError}
          </p>
        )}

        {/* Manual / USB Handheld Scanner Input */}
        <form onSubmit={handleManualSubmit} className="mt-5 border-t border-line pt-4">
          <label
            htmlFor="barcode-manual-input"
            className="mb-1.5 block font-sans text-xs font-semibold text-navy-deep"
          >
            USB reader or manual SKU lookup
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                ref={manualInputRef}
                id="barcode-manual-input"
                data-testid="barcode-manual-input"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={placeholder}
                autoComplete="off"
                className="tabular h-10 pl-9 font-sans text-sm"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              disabled={!manualCode.trim()}
              data-testid="barcode-manual-submit-btn"
            >
              Look up
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
