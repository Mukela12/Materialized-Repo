import { useState, useEffect, useRef, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { dayLabel, type CreatorPromotion } from "@shared/partnerPromotions";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Upload, X, Check, ChevronsUpDown, Plus, Send, Loader2, Wand2,
  Save, Mail, ScanSearch, CheckCircle2, AlertCircle, Package, ArrowRight, Settings2, Lock, Zap,
} from "lucide-react";
import { Link } from "wouter";
import { Switch } from "@/components/ui/switch";
import { useUpload } from "@/hooks/use-upload";
import { ProductCarouselEditor, defaultCarouselSettings, carouselSettingsFromBrandKit, type CarouselSettings } from "@/components/ProductCarouselEditor";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Brand } from "@shared/schema";
import { OverlayComposer } from "@/components/OverlayComposer";
import { PlacementReview } from "@/components/PlacementReview";
import { NO_CATALOG_NOTE } from "@shared/detectionNotes";
import { brandCompletion, brandKey, suggestedBrandsFor } from "@shared/brandSuggestions";
import { defaultFilter } from "cmdk";

/**
 * The brand search's ranking: cmdk's own score, with every brand on MTRLZD
 * above every washed-out suggestion, so the ones that can be picked are never
 * pushed below names that cannot.
 */
const SUGGESTED = "__suggested";
function brandFilter(value: string, search: string, keywords?: string[]): number {
  const suggested = !!keywords?.includes(SUGGESTED);
  const score = defaultFilter(value, search, suggested ? [] : keywords);
  if (score <= 0) return 0;
  return suggested ? score * 0.01 : 0.5 + score * 0.5;
}
import { GalaxyBackdrop, ScanGalaxy } from "@/components/ScanGalaxy";
import { StepStars } from "@/components/StepStars";
import { videoTooLargeMessage, MAX_VIDEO_UPLOAD_LABEL } from "@shared/uploadLimits";

const videoUploadSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  brandIds: z.array(z.string()).optional(),
});

const referralSchema = z.object({
  brandName: z.string().min(1, "Brand name is required"),
  prContactName: z.string().min(1, "Contact name is required"),
  prContactEmail: z.string().email("Valid email required"),
  productCategory: z.string().optional(),
  message: z.string().optional(),
});

type VideoUploadForm = z.infer<typeof videoUploadSchema>;
type ReferralForm = z.infer<typeof referralSchema>;

type DetectionResult = {
  id: string;
  productId: string;
  brandId: string;
  confidence: string;
  reviewStatus?: "pending" | "accepted" | "rejected";
  importedAt?: string | null;
  product?: { name: string } | null;
};

type DetectionJob = {
  id: string;
  status: "pending" | "processing" | "completed" | "failed";
  results: DetectionResult[];
  counts?: { pending: number; accepted: number; rejected: number; readyToImport: number };
  error?: string | null;
};

interface VideoUploadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  brands: Brand[];
  onUpload: (data: VideoUploadForm & { videoUrl: string; selectedBrands: string[]; carouselSettings: CarouselSettings }) => Promise<void>;
  onReferBrand: (data: ReferralForm) => Promise<void>;
  /**
   * Creators only: offer "Enter Creator Challenge" while entries are open
   * (1st to 15th). `enterChallenge` starts it ticked (opened from the
   * challenge card on the homepage).
   */
  offerChallenge?: boolean;
  enterChallenge?: boolean;
}

type Step = "upload" | "details" | "detecting" | "review" | "carousel" | "refer";

const STEP_ORDER = ["upload", "details", "detecting", "review", "carousel"] as const;

const SCAN_MESSAGES = [
  "Uploading video metadata…",
  "Scanning for brand products…",
  "Analysing product placements…",
  "Matching against inventory…",
  "Building product carousel…",
  "Finalising detections…",
];

export function VideoUploadModal({
  open,
  onOpenChange,
  brands,
  onUpload,
  onReferBrand,
  offerChallenge = false,
  enterChallenge: startTicked = false,
}: VideoUploadModalProps) {
  const [step, setStep] = useState<Step>("upload");
  const { data: toolkit } = useQuery<{ status: { open: boolean; closesAt: string }; challenge: { enabled: boolean; title: string; prize: string } }>({
    queryKey: ["/api/toolkit"],
    enabled: offerChallenge && open,
  });
  /**
   * A partner promotion ("MTRLZD x Clipur", client 28 Dec 2026) for a creator
   * whose partner runs one. It takes the place of the site-wide challenge box,
   * so a creator never sees two $2,000 prizes on one form.
   */
  const { data: promo } = useQuery<{ promotion: CreatorPromotion | null }>({
    queryKey: ["/api/promotions/mine"],
    enabled: offerChallenge && open,
  });
  const promotion = offerChallenge ? promo?.promotion ?? null : null;
  const challengeOpen = !!(offerChallenge && !promotion && toolkit?.challenge.enabled && toolkit.status.open);
  const [enterChallenge, setEnterChallenge] = useState(startTicked);
  const [enterPromotion, setEnterPromotion] = useState(startTicked);
  useEffect(() => { if (open) { setEnterChallenge(startTicked); setEnterPromotion(startTicked); } }, [open, startTicked]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>("");
  const [videoDurationSeconds, setVideoDurationSeconds] = useState<number | null>(null);
  const [createdVideoId, setCreatedVideoId] = useState<string | null>(null);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [brandPopoverOpen, setBrandPopoverOpen] = useState(false);
  const [brandQuery, setBrandQuery] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [enableAiDetection, setEnableAiDetection] = useState(true);
  const [carouselSettings, setCarouselSettings] = useState<CarouselSettings>(defaultCarouselSettings);
  const [detectionJob, setDetectionJob] = useState<DetectionJob | null>(null);
  const [scanMsgIdx, setScanMsgIdx] = useState(0);
  const [scanProgress, setScanProgress] = useState(0);
  const scanInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  /** When the scan started, so a slow one can be skipped instead of waited out. */
  const [scanStartedAt, setScanStartedAt] = useState<number | null>(null);
  const [scanElapsed, setScanElapsed] = useState(0);
  const { toast } = useToast();

  /**
   * The brand kit is this creator's saved carousel defaults. Every new video
   * starts from it — that is what the Brand Kit page promises, and until now it
   * was not true: the modal always opened on the generic defaults.
   *
   * `brandDefaults` is what "no choices made for this video yet" means, so it is
   * also what Reset returns to. Resetting to the generic defaults would throw
   * away the brand's own settings, which is not what a brand means by reset.
   */
  const { data: brandKit } = useQuery<unknown>({
    queryKey: ["/api/brand-kit"],
    enabled: open,
  });

  const brandDefaults = useMemo(
    () => carouselSettingsFromBrandKit(brandKit),
    [brandKit],
  );

  /**
   * Seed the editor from the brand kit once per opening, and only when there is
   * nothing to lose: a restored draft is the creator's own earlier work, and
   * edits made in this session are their current work. Neither may be silently
   * overwritten when the query resolves a moment after the modal opens.
   */
  const seededRef = useRef(false);
  const draftRestoredRef = useRef(false);

  useEffect(() => {
    if (!open) {
      seededRef.current = false;
      draftRestoredRef.current = false;
      return;
    }
    if (seededRef.current || draftRestoredRef.current) return;
    if (brandKit === undefined) return; // still loading
    seededRef.current = true;
    setCarouselSettings(brandDefaults);
  }, [open, brandKit, brandDefaults]);

  const { data: trialStatus } = useQuery<{
    hasActiveSubscription: boolean;
    videoCount: number;
    isTrialExhausted: boolean;
    trialVideosAllowed: number;
    trialMaxDurationSeconds: number;
  }>({
    queryKey: ["/api/users/me/trial-status"],
    enabled: open,
  });

  const { uploadFile, isUploading, progress } = useUpload({
    onSuccess: (response) => {
      setVideoUrl(response.objectUrl);
      setStep("details");
    },
    /**
     * There was no onError. A rejected upload threw, nothing caught it, and the
     * box quietly returned to "Drop your video here" — which is what the client
     * saw as "nothing happens" after waiting on a 469MB file.
     */
    onError: (err) => {
      toast({
        title: "Upload failed",
        description: err.message || "The video could not be uploaded. Please try again.",
        variant: "destructive",
      });
    },
  });

  // Draft restore
  const [draftRestored, setDraftRestored] = useState(false);
  useEffect(() => {
    if (!open) setDraftRestored(false);
    if (open) {
      const savedDraft = localStorage.getItem("videoDraft");
      if (savedDraft) {
        try {
          const draft = JSON.parse(savedDraft);
          if (draft.videoUrl) {
            // A draft outranks the brand kit — it is work this creator already
            // did on this video. Flagged so the seeding effect stands down.
            draftRestoredRef.current = true;
            setVideoUrl(draft.videoUrl);
            setSelectedBrands(draft.selectedBrands || []);
            setCarouselSettings(draft.carouselSettings || brandDefaults);
            setEnableAiDetection(draft.enableAiDetection ?? true);
            form.setValue("title", draft.title || "");
            form.setValue("description", draft.description || "");
            setStep("details");
            // Said in the dialog, under its title. It was a toast, and on a
            // phone the toast lands at the top of the screen, on the dialog's
            // own title (UI review, 28 Dec 2026).
            setDraftRestored(true);
          } else {
            localStorage.removeItem("videoDraft");
          }
        } catch {
          localStorage.removeItem("videoDraft");
        }
      }
    }
  }, [open]);

  // Cleanup intervals on unmount / close
  useEffect(() => {
    if (!open) {
      clearIntervals();
    }
  }, [open]);

  const clearIntervals = () => {
    if (scanInterval.current) clearInterval(scanInterval.current);
    if (pollInterval.current) clearInterval(pollInterval.current);
    scanInterval.current = null;
    pollInterval.current = null;
  };

  const form = useForm<VideoUploadForm>({
    resolver: zodResolver(videoUploadSchema),
    defaultValues: { title: "", description: "", brandIds: [] },
  });

  const referralForm = useForm<ReferralForm>({
    resolver: zodResolver(referralSchema),
    defaultValues: {
      brandName: "",
      prContactName: "",
      prContactEmail: "",
      productCategory: "",
      message: "",
    },
  });

  const getVideoDuration = (file: File): Promise<number> =>
    new Promise((resolve) => {
      const el = document.createElement("video");
      el.preload = "metadata";
      el.onloadedmetadata = () => {
        URL.revokeObjectURL(el.src);
        resolve(el.duration);
      };
      el.onerror = () => resolve(0);
      el.src = URL.createObjectURL(file);
    });

  const validateAndUpload = async (file: File) => {
    /**
     * Size first, before reading duration or starting a transfer. Cloudinary
     * rejects an oversized video only after it has been sent, so without this
     * the user waits out the whole upload to be told no.
     */
    const tooLarge = videoTooLargeMessage(file.size);
    if (tooLarge) {
      toast({ title: "Video too large", description: tooLarge, variant: "destructive" });
      return;
    }

    const duration = await getVideoDuration(file);
    setVideoDurationSeconds(Math.round(duration));

    // Trial restriction: max 120 seconds
    if (trialStatus && !trialStatus.hasActiveSubscription) {
      const maxSecs = trialStatus.trialMaxDurationSeconds ?? 120;
      if (duration > maxSecs) {
        toast({
          title: "Video too long for free trial",
          description: `Your free trial is limited to ${maxSecs / 60} minute${maxSecs / 60 !== 1 ? "s" : ""}. Subscribe to upload longer videos.`,
          variant: "destructive",
        });
        return;
      }
    }

    setVideoFile(file);
    await uploadFile(file);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await validateAndUpload(file);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("video/")) await validateAndUpload(file);
  };

  /**
   * Featured Brands search (client, 4 Dec 2026): it predicts as you type, and
   * well-known brands that are not on MTRLZD yet are listed washed out so the
   * search never looks empty. They cannot be picked; "Invite" takes the
   * creator to the standard invite form with the name filled in.
   */
  const suggestedBrands = useMemo(() => suggestedBrandsFor(brands.map((b) => b.name)), [brands]);
  const brandGhost = useMemo(
    () => brandCompletion(brandQuery, [...brands.map((b) => b.name), ...suggestedBrands]),
    [brandQuery, brands, suggestedBrands],
  );
  // What "Invite" offers: the predicted name when there is one ("pra" invites Prada).
  const typedBrand = (brandGhost ? brandQuery + brandGhost : brandQuery).trim();
  const typedIsOnPlatform = typedBrand !== "" && brands.some((b) => brandKey(b.name) === brandKey(typedBrand));
  const inviteBrand = (name: string) => {
    const suggested = suggestedBrands.find((n) => brandKey(n) === brandKey(name));
    referralForm.setValue("brandName", suggested ?? name.trim());
    setBrandPopoverOpen(false);
    setBrandQuery("");
    setStep("refer");
  };

  const toggleBrand = (brandId: string) => {
    setSelectedBrands((prev) =>
      prev.includes(brandId) ? prev.filter((id) => id !== brandId) : [...prev, brandId]
    );
  };

  // Create video record (draft) and start AI detection
  const startDetectionMutation = useMutation({
    mutationFn: async (formData: VideoUploadForm) => {
      // 1. Create the video record
      const createRes = await apiRequest("POST", "/api/videos", {
        title: formData.title,
        description: formData.description || "",
        videoUrl,
        brandIds: selectedBrands,
        status: "draft",
        durationSeconds: videoDurationSeconds ?? undefined,
      });
      const video = await createRes.json();
      setCreatedVideoId(video.id);

      // 2. Trigger AI detection
      const detectRes = await apiRequest("POST", `/api/videos/${video.id}/detections`, {
        brandIds: selectedBrands,
        videoTitle: formData.title,
        videoDescription: formData.description || "",
      });
      const job: DetectionJob = await detectRes.json();
      return { video, job };
    },
    onSuccess: ({ video, job }) => {
      setDetectionJob({ ...job, results: [] });
      setStep("detecting");
      startScanAnimation();
      startPolling(video.id);
    },
    /**
     * This mutation does TWO things — creates the video, then starts detection —
     * so a failure in the first was being reported as a failure in the second.
     *
     * A creator who has used their free video gets 403 TRIAL_EXHAUSTED from
     * POST /api/videos and was shown "Detection failed — could not start AI
     * scan", which is not what happened, points at the wrong subsystem, and
     * offers "try again" for something retrying cannot fix. Observed in the
     * wild: it sent someone hunting an AI bug for hours before a client demo.
     */
    onError: (err: any) => {
      const code = err?.code ?? err?.error;
      if (code === "TRIAL_EXHAUSTED") {
        toast({
          title: "You've used your free video",
          description: "Subscribe to upload more. Your first video stays live.",
          variant: "destructive",
        });
        return;
      }
      if (code === "TRIAL_DURATION_EXCEEDED") {
        toast({
          title: "Video too long for the free trial",
          description: "Free uploads are capped at 2 minutes. Subscribe to remove the limit.",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Upload failed",
        description: err?.message ?? "Something went wrong. Please try again.",
        variant: "destructive",
      });
    },
  });

  const startScanAnimation = () => {
    setScanMsgIdx(0);
    setScanProgress(0);
    const started = Date.now();
    setScanStartedAt(started);
    setScanElapsed(0);
    scanInterval.current = setInterval(() => {
      setScanElapsed(Date.now() - started);
      setScanMsgIdx((i) => (i + 1) % SCAN_MESSAGES.length);
      setScanProgress((p) => Math.min(p + 12, 90));
    }, 1400);
  };

  const startPolling = (videoId: string) => {
    pollInterval.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/videos/${videoId}/detections`);
        // Signed out, or the video is gone: this answer will not change, so
        // stop asking and let them carry on by hand.
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          clearIntervals();
          setStep("carousel");
          return;
        }
        if (!res.ok) return; // a hiccup: keep polling
        const job: DetectionJob = await res.json();
        if (job.status === "completed" || job.status === "failed") {
          clearIntervals();
          setScanProgress(100);
          setDetectionJob(job);
          // Placements go to review first: nothing reaches the carousel until
          // someone accepts it. No placements, nothing to review.
          // Long enough to see the stars light and the count land.
          const found = job.status === "completed" && job.results.length > 0;
          setTimeout(() => setStep(found ? "review" : "carousel"), found ? 2200 : 900);
        }
      } catch {
        // keep polling
      }
    }, 1500);
  };

  /** Leave review for the carousel with the latest decisions in hand. */
  const leaveReview = async () => {
    if (createdVideoId) {
      try {
        const res = await fetch(`/api/videos/${createdVideoId}/detections`);
        if (res.ok) setDetectionJob(await res.json());
      } catch { /* keep what we have */ }
    }
    setStep("carousel");
  };

  const handleDetailsSubmit = async (formData: VideoUploadForm) => {
    if (enableAiDetection && selectedBrands.length > 0) {
      startDetectionMutation.mutate(formData);
    } else {
      // Skip detection — create video and go straight to carousel
      const createRes = await apiRequest("POST", "/api/videos", {
        title: formData.title,
        description: formData.description || "",
        videoUrl,
        brandIds: selectedBrands,
        status: "draft",
        durationSeconds: videoDurationSeconds ?? undefined,
      });
      const video = await createRes.json();
      setCreatedVideoId(video.id);
      setStep("carousel");
    }
  };

  const handlePublish = async () => {
    setIsSubmitting(true);
    try {
      if (createdVideoId) {
        // PATCH existing video draft with final settings
        await apiRequest("PATCH", `/api/videos/${createdVideoId}`, {
          status: "published",
          carouselSettings: JSON.stringify(carouselSettings),
        });
        // Turn the detected products into clickable overlays so the published
        // video is actually shoppable (non-fatal if there are no detections).
        try {
          await apiRequest("POST", `/api/videos/${createdVideoId}/overlays/import-detections`, {});
        } catch {
          /* video still publishes even if overlay import fails */
        }
        // Partner promotion entry, ticked on the details step.
        if (promotion && enterPromotion) {
          try {
            await apiRequest("POST", `/api/videos/${createdVideoId}/promotion`, { promotionId: promotion.id });
            toast({ title: `Entered in ${promotion.title}`, description: "Share it with your audience. The video with the most sales from its buttons wins." });
          } catch {
            toast({ title: "Published, but not entered", description: "The promotion entry did not go through. Talk to the MTRLZD team.", variant: "destructive" });
          }
        }
        // Creator Challenge entry, ticked on the details step.
        if (challengeOpen && enterChallenge) {
          try {
            await apiRequest("POST", `/api/videos/${createdVideoId}/challenge`, { enter: true });
            queryClient.invalidateQueries({ queryKey: ["/api/toolkit"] });
            toast({ title: "Entered in the Creator Challenge", description: "Share it with your audience: views, clicks, sales and reposts all count." });
          } catch {
            toast({ title: "Published, but not entered", description: "The challenge entry did not go through. Try again from your homepage.", variant: "destructive" });
          }
        }
        /**
         * Refresh the lists before the modal closes.
         *
         * handleSaveDraft has always done this and publish never did, so with
         * staleTime: Infinity and no refetch on focus, publishing showed
         * "Video Published!" and left My Campaigns exactly as it was — usually
         * empty. The video was in the database the whole time; the page it
         * lands on simply never asked again. It looked like the upload had been
         * silently thrown away.
         *
         * Publishing also puts the video in the global library, so that list is
         * stale too.
         */
        queryClient.invalidateQueries({ queryKey: ["/api/videos"] });
        queryClient.invalidateQueries({ queryKey: ["/api/videos/library"] });
        toast({ title: "Video Published!", description: "Your video with product carousel is now live." });
      } else {
        // Fallback if no video was created
        const formData = form.getValues();
        await onUpload({
          ...formData,
          videoUrl,
          selectedBrands,
          carouselSettings,
        });
      }
      localStorage.removeItem("videoDraft");
      resetAndClose();
    } catch {
      toast({ title: "Publish failed", description: "Could not publish video.", variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const outreachMutation = useMutation({
    mutationFn: (payload: object) => apiRequest("POST", "/api/brand-outreach", payload),
    onSuccess: () => {
      toast({ title: "Outreach Sent!", description: "Your message has been sent to the brand's PR contact." });
      setStep("details");
      referralForm.reset();
    },
    onError: () => {
      toast({ title: "Failed to Send", description: "Could not send the outreach email.", variant: "destructive" });
    },
  });

  const handleReferralSubmit = async (data: ReferralForm) => {
    if (videoUrl) {
      const videoTitle = form.getValues("title") || "Untitled Video";
      outreachMutation.mutate({
        brandName: data.brandName,
        prContactName: data.prContactName,
        prContactEmail: data.prContactEmail,
        creatorMessage: data.message,
        videoUrl,
        videoTitle,
      });
    } else {
      setIsSubmitting(true);
      try {
        await onReferBrand(data);
        setStep("details");
        referralForm.reset();
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleSaveDraft = async () => {
    if (!videoUrl) {
      toast({ title: "Cannot Save Draft", description: "Please upload a video first.", variant: "destructive" });
      return;
    }
    const formData = form.getValues();
    if (!formData.title?.trim()) {
      toast({ title: "Campaign Title Required", description: "Please enter a campaign title before saving.", variant: "destructive" });
      return;
    }
    setIsSubmitting(true);
    try {
      const createRes = await apiRequest("POST", "/api/videos", {
        title: formData.title.trim(),
        description: formData.description || "",
        videoUrl,
        brandIds: selectedBrands,
        status: "draft",
        durationSeconds: videoDurationSeconds ?? undefined,
      });
      const video = await createRes.json();
      setCreatedVideoId(video.id);
      localStorage.removeItem("videoDraft");
      queryClient.invalidateQueries({ queryKey: ["/api/videos"] });
      toast({ title: "Draft Saved", description: `"${formData.title.trim()}" has been saved to your campaigns.` });
      resetAndClose();
    } catch {
      toast({ title: "Save Failed", description: "Could not save draft. Please try again.", variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetAndClose = () => {
    clearIntervals();
    setStep("upload");
    setVideoFile(null);
    setVideoUrl("");
    setVideoDurationSeconds(null);
    setCreatedVideoId(null);
    setSelectedBrands([]);
    setEnableAiDetection(true);
    setCarouselSettings(brandDefaults);
    setDetectionJob(null);
    setScanProgress(0);
    setScanMsgIdx(0);
    form.reset();
    referralForm.reset();
    onOpenChange(false);
  };

  const stepTitles: Record<Step, string> = {
    upload: "Upload Video",
    details: "Campaign Details",
    detecting: "AI Product Scan",
    review: "Review Placements",
    carousel: "Carousel Settings",
    refer: videoUrl ? "Brand Outreach" : "Refer a Brand",
  };

  const stepDescriptions: Record<Step, string> = {
    upload: "Upload your video to start building a shoppable campaign",
    details: "Name your campaign, select featured brands and enable AI product detection",
    detecting: "Gemini AI is scanning your video for brand products",
    review: "Check each product the AI found. Accept the right ones; delete the rest",
    carousel: "Customize how the product carousel appears on your video",
    refer: videoUrl
      ? "Can't find a brand? Send them a direct outreach email with your video"
      : "Can't find a brand? Refer them to join the platform",
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`${step === "review" ? "max-w-5xl" : "max-w-2xl"} max-h-[90vh] overflow-y-auto`}>
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">{stepTitles[step]}</DialogTitle>
          <DialogDescription>{stepDescriptions[step]}</DialogDescription>
          {draftRestored && step === "details" && (
            <p className="text-xs text-muted-foreground" role="status" data-testid="text-draft-restored">
              Your previous draft has been restored.
            </p>
          )}
        </DialogHeader>

        {/* Step indicator: stars on a strip of night sky, the current one
            pulsing with dust (client, 4 Dec 2026). */}
        {step !== "refer" && (
          <StepStars steps={STEP_ORDER} current={step} label={step} className="mb-2" />
        )}

        {/* ── STEP: UPLOAD ── */}
        {step === "upload" && (
          <>
            {/* Trial exhausted gate */}
            {trialStatus?.isTrialExhausted && !trialStatus.hasActiveSubscription ? (
              <div className="rounded-panel border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-8 text-center space-y-4">
                <div className="h-14 w-14 mx-auto rounded-full bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center">
                  <Lock className="h-7 w-7 text-amber-600 dark:text-amber-400" />
                </div>
                <div>
                  <p className="font-semibold text-base text-foreground">Free trial limit reached</p>
                  <p className="text-sm text-muted-foreground mt-1 max-w-xs mx-auto leading-relaxed">
                    You've used your 1 free trial video. Subscribe to unlock unlimited uploads, longer videos, and all pro features.
                  </p>
                </div>
                <Link href="/creator/settings/subscription" onClick={() => onOpenChange(false)}>
                  <Button data-testid="button-upgrade-from-modal" className="rounded-full gap-2">
                    <Zap className="h-4 w-4" />
                    See plans & subscribe
                  </Button>
                </Link>
              </div>
            ) : (
              <>
                {/* Trial info banner */}
                {trialStatus && !trialStatus.hasActiveSubscription && (
                  <div className="flex items-start gap-3 p-3 rounded-inner bg-primary/5 border border-primary/20 text-xs text-muted-foreground mb-1">
                    <Lock className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                    <span>
                      <strong className="text-foreground">Free trial:</strong> 1 video allowed, max 2 minutes. Upload will be blocked if the video exceeds 2 minutes.{" "}
                      <Link href="/creator/settings/subscription" onClick={() => onOpenChange(false)} className="text-primary underline">
                        Subscribe for unlimited access.
                      </Link>
                    </span>
                  </div>
                )}
                {isUploading ? (
                  /* While the file uploads, the scan's galaxy turns behind the
                     progress (client, 4 Dec 2026: "something interesting on the
                     screen" while the user waits). */
                  <GalaxyBackdrop className="min-h-[260px] rounded-xl">
                    <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-3 px-6 text-center" data-testid="upload-galaxy">
                      <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#a7beff]">Uploading</p>
                      <p className="text-2xl font-semibold tabular-nums" aria-live="polite">{progress}%</p>
                      <div className="h-1 w-full max-w-xs overflow-hidden rounded-full bg-white/12" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Upload progress">
                        <div className="h-full rounded-full bg-[#a7beff] transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${Math.max(2, progress)}%` }} />
                      </div>
                    </div>
                  </GalaxyBackdrop>
                ) : (
                <div
                  className="border-2 border-dashed rounded-panel p-12 text-center cursor-pointer transition-colors hover:border-primary hover:bg-primary/5"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => document.getElementById("video-input")?.click()}
                >
                  <input
                    id="video-input"
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={handleFileSelect}
                    data-testid="input-video-file"
                  />
                    <div className="space-y-4">
                      <div className="h-16 w-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
                        <Upload className="h-8 w-8 text-primary" />
                      </div>
                      <div>
                        <p className="font-medium">Drop your video here or click to browse</p>
                        <p className="text-sm text-muted-foreground mt-1">MP4, MOV, WebM</p>
                        {/* The client asked for this outright: the limit belongs
                            on screen BEFORE a file is chosen, not in an error
                            after a 469MB wait. */}
                        <div
                          className="mt-3 mx-auto max-w-sm rounded-inner border border-amber-500/40 bg-amber-500/10 px-3 py-2"
                          data-testid="notice-upload-limit"
                        >
                          <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                            Maximum file size {MAX_VIDEO_UPLOAD_LABEL}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Larger videos are refused by our video host. Compress or trim before uploading.
                          </p>
                        </div>
                      </div>
                    </div>
                </div>
                )}
              </>
            )}
          </>
        )}

        {/* ── STEP: DETAILS ── */}
        {step === "details" && (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleDetailsSubmit)} className="space-y-5">
              {videoFile && (
                <Card className="bg-muted/50">
                  <CardContent className="p-4 flex items-center gap-3">
                    <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                      <Upload className="h-4 w-4 text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{videoFile.name}</p>
                      <p className="text-xs text-muted-foreground">{(videoFile.size / (1024 * 1024)).toFixed(2)} MB</p>
                    </div>
                    <Badge variant="secondary" className="bg-green-500/20 text-green-600 text-xs">Uploaded</Badge>
                  </CardContent>
                </Card>
              )}

              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Campaign Title</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Spring Skincare Edit, Paris Travel Vlog" {...field} data-testid="input-video-title" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Describe your video. It helps AI detect the right products"
                        className="min-h-[80px]"
                        {...field}
                        data-testid="input-video-description"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Brand selection */}
              <div className="space-y-2">
                <Label>Featured Brands</Label>
                <div className="flex flex-wrap gap-2 mb-1">
                  {selectedBrands.map((brandId) => {
                    const brand = brands.find((b) => b.id === brandId);
                    return brand ? (
                      <Badge key={brandId} variant="secondary" className="gap-1 pr-1">
                        {brand.name}
                        <button type="button" onClick={() => toggleBrand(brandId)} className="ml-1 rounded-full p-0.5 hover:bg-muted">
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ) : null;
                  })}
                </div>

                <Popover open={brandPopoverOpen} onOpenChange={setBrandPopoverOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" className="w-full justify-between" data-testid="button-select-brands">
                      Select brands featured in your video
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-full p-0" align="start">
                    <Command filter={brandFilter}>
                      <div className="relative">
                        <CommandInput
                          placeholder="Search brands"
                          value={brandQuery}
                          onValueChange={setBrandQuery}
                          className="pr-10"
                          data-testid="input-search-brands"
                          onKeyDown={(e) => {
                            // Tab, or the right arrow at the end, takes the faint completion.
                            const atEnd = e.currentTarget.selectionStart === brandQuery.length;
                            if (brandGhost && (e.key === "Tab" || (e.key === "ArrowRight" && atEnd))) {
                              e.preventDefault();
                              setBrandQuery(brandQuery + brandGhost);
                            }
                          }}
                        />
                        {/* The completion, drawn behind the typed text at the input's own position. */}
                        {brandGhost && (
                          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-9 right-10 flex items-center overflow-hidden text-sm">
                            <span className="invisible whitespace-pre">{brandQuery}</span>
                            <span className="whitespace-pre text-muted-foreground/60" data-testid="text-brand-completion">{brandGhost}</span>
                          </div>
                        )}
                        {/* "The search is alive": three dots on a heartbeat. */}
                        <span aria-hidden="true" className="brand-beat pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 gap-[3px]" data-testid="brand-search-beat">
                          <i /><i /><i />
                        </span>
                      </div>
                      <CommandList>
                        <CommandEmpty>
                          <p className="px-4 py-3 text-center text-sm text-muted-foreground">No brand by that name yet.</p>
                        </CommandEmpty>
                        <CommandGroup>
                          {brands.map((brand) => (
                            <CommandItem key={brand.id} value={brand.name} onSelect={() => toggleBrand(brand.id)}>
                              <Check className={`mr-2 h-4 w-4 ${selectedBrands.includes(brand.id) ? "opacity-100" : "opacity-0"}`} />
                              {brand.name}
                              {brand.category && <Badge variant="secondary" className="ml-2 text-xs">{brand.category}</Badge>}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                        {/* Not on MTRLZD yet: shown, washed out, and not selectable. Their
                            own group, because cmdk only re-sorts items that can be picked:
                            in one group they stayed above the real brands. */}
                        <CommandGroup>
                          {suggestedBrands.map((name) => (
                            <CommandItem key={`suggested-${name}`} value={name} keywords={[SUGGESTED]} disabled className="text-muted-foreground data-[disabled=true]:opacity-45" data-testid="item-suggested-brand">
                              <span className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
                              {name}
                              <span className="sr-only"> (not on MTRLZD yet)</span>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                        {typedBrand && !typedIsOnPlatform && (
                          <CommandGroup forceMount className="border-t">
                            <CommandItem forceMount value={`invite ${typedBrand}`} keywords={[SUGGESTED]} onSelect={() => inviteBrand(typedBrand)} className="gap-2" data-testid="button-refer-brand">
                              <Plus className="h-4 w-4" />
                              Invite {suggestedBrands.find((n) => brandKey(n) === brandKey(typedBrand)) ?? typedBrand} to MTRLZD
                            </CommandItem>
                          </CommandGroup>
                        )}
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setStep("refer")}
                  className="gap-2 text-muted-foreground"
                  data-testid="button-refer-new-brand"
                >
                  <Plus className="h-4 w-4" />
                  Can't find a brand? Invite them to join
                </Button>
              </div>

              {/* AI Detection toggle */}
              {selectedBrands.length > 0 && (
                <Card className="bg-gradient-to-r from-primary/5 to-chart-2/5 border-primary/20">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                          <Wand2 className="h-5 w-5 text-primary" />
                        </div>
                        <div>
                          <p className="font-medium text-sm">AI Product Detection</p>
                          <p className="text-xs text-muted-foreground">
                            Gemini scans your video for products from {selectedBrands.length} brand{selectedBrands.length > 1 ? "s" : ""}
                          </p>
                        </div>
                      </div>
                      <Switch checked={enableAiDetection} onCheckedChange={setEnableAiDetection} data-testid="switch-ai-detection" />
                    </div>
                  </CardContent>
                </Card>
              )}

              {promotion && (
                <label className="flex cursor-pointer items-start gap-3 rounded-inner border p-3.5 transition-colors hover:bg-muted/40" data-testid="label-enter-promotion">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    checked={enterPromotion}
                    onChange={(e) => setEnterPromotion(e.target.checked)}
                    data-testid="checkbox-enter-promotion"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">Enter the {promotion.prize} Promotion</span>
                    <span className="block text-xs text-muted-foreground">
                      <span className="font-medium text-foreground/80" data-testid="text-promotion-title">{promotion.title} promotion.</span> The most engaged shoppable video wins {promotion.prize}. Entries close {dayLabel(promotion.entriesClose)}, and the winner is announced {dayLabel(promotion.announceOn)}. You enter when you publish.
                    </span>
                  </span>
                </label>
              )}

              {challengeOpen && toolkit && (
                <label className="flex cursor-pointer items-start gap-3 rounded-inner border p-3.5 transition-colors hover:bg-muted/40" data-testid="label-enter-challenge">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    checked={enterChallenge}
                    onChange={(e) => setEnterChallenge(e.target.checked)}
                    data-testid="checkbox-enter-challenge"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">Enter {toolkit.challenge.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {toolkit.challenge.prize} for the most engaged video. Entries close {new Date(new Date(toolkit.status.closesAt).getTime() - 1).toLocaleDateString(undefined, { day: "numeric", month: "long", timeZone: "UTC" })}. You enter when you publish.
                    </span>
                  </span>
                </label>
              )}

              <Separator />

              <div className="flex justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSaveDraft}
                  disabled={isSubmitting}
                  className="gap-2"
                  data-testid="button-save-draft"
                >
                  {isSubmitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving…</> : <><Save className="h-4 w-4" /> Save Draft</>}
                </Button>
                <div className="flex gap-3">
                  <Button type="button" variant="ghost" onClick={resetAndClose} disabled={isSubmitting}>Cancel</Button>
                  <Button
                    type="submit"
                    disabled={startDetectionMutation.isPending || isSubmitting}
                    className="rounded-full gap-2"
                    data-testid="button-next-step"
                  >
                    {startDetectionMutation.isPending ? (
                      <><Loader2 className="h-4 w-4 animate-spin" /> Starting…</>
                    ) : enableAiDetection && selectedBrands.length > 0 ? (
                      <><ScanSearch className="h-4 w-4" /> Scan & Continue</>
                    ) : (
                      <><ArrowRight className="h-4 w-4" /> Continue</>
                    )}
                  </Button>
                </div>
              </div>
            </form>
          </Form>
        )}

        {/* ── STEP: DETECTING ── */}
        {step === "detecting" && (
          <div className="space-y-8 py-4">
            {/* The galaxy turns while the AI scans; when it finishes, a star
                lights for each product and the headline counts up to the number
                (client, 1 Dec 2026: "something interesting to look at while
                waiting"). */}
            <ScanGalaxy
              message={SCAN_MESSAGES[scanMsgIdx]}
              brands={brands.filter((b) => selectedBrands.includes(b.id)).map((b) => b.name)}
              progress={scanProgress}
              found={detectionJob && (detectionJob.status === "completed" || detectionJob.status === "failed") ? detectionJob.results.length : null}
            >
              {/* A scan usually takes about a minute. After two, offer a way
                  on: the scan keeps running and its placements wait under
                  Review AI in the video's Timeline Overlays. */}
              {scanStartedAt && scanElapsed > 120_000 && (
                <div data-testid="scan-slow">
                  <p>This is taking longer than usual.</p>
                  <button
                    type="button"
                    className="mt-1 font-medium text-white underline underline-offset-2"
                    onClick={() => { clearIntervals(); setStep("carousel"); }}
                    data-testid="button-skip-scan"
                  >
                    Skip and add products by hand
                  </button>
                  <p className="mt-1">Anything the AI finds will wait for you under Review AI.</p>
                </div>
              )}
            </ScanGalaxy>

            {/* Detected product pills (rolling in) */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Detected Products</p>
              {detectionJob?.results && detectionJob.results.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {detectionJob.results.map((r) => (
                    <Badge key={r.id} variant="secondary" className="gap-1.5 py-1.5 px-3">
                      <Package className="h-3 w-3" />
                      {r.product?.name || r.productId}
                      <span className="text-[11px] opacity-60">{Math.round(Number(r.confidence) * 100)}%</span>
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground italic">Scanning in progress…</p>
              )}
            </div>
          </div>
        )}

        {/* ── STEP: REVIEW ── */}
        {step === "review" && createdVideoId && (
          <div className="space-y-5">
            <PlacementReview
              videoId={createdVideoId}
              videoUrl={videoUrl}
              onImported={() => leaveReview()}
            />
            {/* Undecided placements wait; they can be reviewed later from the
                video's Timeline Overlays. */}
            <div className="flex justify-end">
              <Button type="button" variant="outline" onClick={() => leaveReview()} data-testid="button-review-continue">
                Continue to carousel
              </Button>
            </div>
          </div>
        )}

        {/* ── STEP: CAROUSEL ── */}
        {step === "carousel" && (
          <div className="space-y-5">
            {/* Detection summary: what review put on the carousel, and what is
                still waiting (nothing unaccepted is shown to viewers). */}
            {detectionJob && (() => {
              const onCarousel = detectionJob.results.filter((r) => r.importedAt);
              const waiting = detectionJob.results.filter((r) => r.reviewStatus === "pending").length;
              const done = detectionJob.status === "completed";
              return (
                <Card className={done ? "border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/20" : "border-muted"}>
                  <CardContent className="p-3 flex items-start gap-3">
                    {done ? (
                      <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
                    ) : (
                      <AlertCircle className="h-5 w-5 text-amber-500 mt-0.5 shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium" data-testid="text-detection-summary">
                        {!done
                          // It used to say "AI scan completed" here when the
                          // scan had FAILED. Say what happened.
                          ? (detectionJob.status !== "failed"
                              // Skipped while it was still running.
                              ? "The AI is still scanning. Anything it finds will wait for you under Review AI."
                              : detectionJob.error?.startsWith("AI detection is not set up")
                                ? "AI detection isn't switched on yet. Add your products below."
                                : "The AI scan didn't finish. Add your products below.")
                          : detectionJob.results.length === 0
                            ? (detectionJob.error === NO_CATALOG_NOTE
                                ? "The tagged brands haven't added products yet, so there was nothing for the AI to look for. Add products below."
                                : "AI found no products from the tagged brands")
                            : onCarousel.length > 0
                              ? `${onCarousel.length} AI placement${onCarousel.length !== 1 ? "s" : ""} on your carousel`
                              : "No AI placements on your carousel yet"}
                      </p>
                      {waiting > 0 && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {waiting} still to review. They stay off the carousel until you accept them.{" "}
                          <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => setStep("review")} data-testid="button-back-to-review">
                            Review now
                          </button>
                        </p>
                      )}
                      {onCarousel.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {onCarousel.map((r) => (
                            <Badge key={r.id} variant="secondary" className="text-xs gap-1">
                              <Package className="h-2.5 w-2.5" />
                              {r.product?.name || "Product"}
                              <span className="opacity-60">{Math.round(Number(r.confidence) * 100)}%</span>
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })()}

            {/* Carousel editor */}
            <div className="rounded-xl border overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-3 bg-muted/50 border-b">
                <Settings2 className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold">Carousel Customization</span>
              </div>
              <div className="p-4">
                <ProductCarouselEditor
                  settings={carouselSettings}
                  onChange={setCarouselSettings}
                  onReset={() => setCarouselSettings(brandDefaults)}
                  videoUrl={videoUrl}
                  compact
                />
              </div>
            </div>

            {/* Shoppable links, before publishing rather than after.
                These used to live only in the detail sheet, so making a sample
                video shoppable meant publishing it, finding it again and opening
                it. The draft already exists by this step, which is what overlays
                need to attach to. Same component as the sheet — one form, one
                set of fields. */}
            {createdVideoId && (
              <OverlayComposer videoId={createdVideoId} startExpanded={false} />
            )}

            <Separator />

            <div className="flex justify-between gap-3">
              <Button type="button" variant="outline" onClick={handleSaveDraft} className="gap-2" data-testid="button-save-draft-carousel">
                <Save className="h-4 w-4" />
                Save Draft
              </Button>
              <div className="flex gap-3">
                <Button type="button" variant="ghost" onClick={() => setStep("details")}>Back</Button>
                <Button
                  onClick={handlePublish}
                  disabled={isSubmitting}
                  className="rounded-full gap-2"
                  data-testid="button-publish-video"
                >
                  {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                  Publish Video
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── STEP: REFER ── */}
        {step === "refer" && (
          <Form {...referralForm}>
            <form onSubmit={referralForm.handleSubmit(handleReferralSubmit)} className="space-y-6">
              <Card className="bg-gradient-to-r from-primary/10 to-chart-2/10 border-0">
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="h-10 w-10 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0">
                      {videoUrl ? <Mail className="h-5 w-5 text-primary" /> : <Send className="h-5 w-5 text-primary" />}
                    </div>
                    <div>
                      <p className="font-medium">{videoUrl ? "Direct Brand Outreach" : "Invite a Brand"}</p>
                      <p className="text-sm text-muted-foreground">
                        {videoUrl
                          ? "We'll email the brand's PR contact with a preview of your video and a one-click authorization button."
                          : "Help us bring more brands to the platform. We'll send them an invitation on your behalf."}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <div className="grid gap-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={referralForm.control}
                    name="brandName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Brand Name</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g., Nike" {...field} data-testid="input-brand-name" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={referralForm.control}
                    name="productCategory"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Category <span className="text-muted-foreground text-xs">(optional)</span></FormLabel>
                        <FormControl>
                          <Input placeholder="e.g., Fashion" {...field} data-testid="input-product-category" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={referralForm.control}
                    name="prContactName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>PR Contact Name</FormLabel>
                        <FormControl>
                          <Input placeholder="Contact name" {...field} data-testid="input-contact-name" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={referralForm.control}
                    name="prContactEmail"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>PR Contact Email</FormLabel>
                        <FormControl>
                          <Input placeholder="pr@brand.com" type="email" {...field} data-testid="input-contact-email" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={referralForm.control}
                  name="message"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Message <span className="text-muted-foreground text-xs">(optional)</span></FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Tell the brand about your video and why it's a great fit…"
                          className="min-h-[80px]"
                          {...field}
                          data-testid="input-referral-message"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="flex justify-between gap-3">
                <Button type="button" variant="ghost" onClick={() => setStep("details")}>Back</Button>
                <Button type="submit" disabled={isSubmitting || outreachMutation.isPending} className="gap-2 rounded-full" data-testid="button-send-referral">
                  {(isSubmitting || outreachMutation.isPending)
                    ? <Loader2 className="h-4 w-4 animate-spin mr-1" />
                    : videoUrl ? <Mail className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                  {videoUrl ? "Send Outreach" : "Send Invitation"}
                </Button>
              </div>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}

