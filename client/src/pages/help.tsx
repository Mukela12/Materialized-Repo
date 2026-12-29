import { useState } from "react";
import { Link, useLocation } from "wouter";
import { payoutSentence } from "@/lib/payoutCopy";
import { COMPANY } from "@/lib/company";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Search,
  HelpCircle,
  BookOpen,
  Video,
  MessageCircle,
  Mail,
  ExternalLink,
  Upload,
  Link2,
  BarChart3,
  Code,
  Package,
  Users,
  Palette,
  Library,
  ListVideo,
  Wallet,
} from "lucide-react";

type Audience = "creator" | "brand" | "publisher";
type Faq = { question: string; answer: string };
type QuickLink = { icon: React.ElementType; label: string; href: string };

const EMBED_FAQ: Faq = {
  question: "How do I embed videos on my website?",
  answer: "Open any published video's menu and click 'Preview & Share', or open the video and tap 'Open preview & download'. Copy the embed code and paste it into your website's HTML. We provide both standard and responsive embed options.",
};
const ANALYTICS_FAQ: Faq = {
  question: "What analytics are available?",
  answer: "Track views, clicks, click-through rate (CTR), and revenue for each video. The Analytics page shows trends over time, geographic breakdown, and device types. You can also filter and sort performance data.",
};

/**
 * One set of questions and shortcuts per account type (UI review, 28 Dec
 * 2026). There was one set, written for creators, so a brand was shown "How do
 * I earn commission?" and "Refer a Brand", and a Publisher's Help opened with
 * "Upload Video", which a Publisher cannot do.
 */
const FAQS: Record<Audience, Faq[]> = {
  creator: [
    {
      question: "How do I upload a video?",
      answer: "Click the 'Upload Video' button on the dashboard or My Campaigns page. You can drag and drop your video file or click to browse. Supported formats include MP4, MOV, and WebM up to 500MB.",
    },
    {
      question: "How does product detection work?",
      answer: "After you upload a video and select the brands featured in it, our AI analyzes video frames to detect products from the brand's inventory. Detected products appear in an interactive carousel on your published video.",
    },
    {
      question: "How do I earn commission?",
      answer: `You earn commission when viewers click on products in your video carousel and make purchases. Your commission rate is shown in the Affiliate Links section of your dashboard. ${payoutSentence()}`,
    },
    {
      question: "What is the 'Refer a Brand' feature?",
      answer: "If a brand you want to feature isn't on our platform, you can refer them. Fill out the referral form with their PR contact information, and we'll send them an invitation. When they join, you earn bonus commissions on their products.",
    },
    EMBED_FAQ,
    ANALYTICS_FAQ,
  ],
  brand: [
    {
      question: "How do my products get into a video?",
      answer: "A creator uploads a video and tags your brand. Our AI analyzes the video frames to detect products from your inventory, and the detected products appear in an interactive carousel on the published video.",
    },
    {
      question: "How do I add my products?",
      answer: "Open Product Inventory. You can add a product by hand with 'Add Product', or connect your store so your catalog is brought in for you.",
    },
    {
      question: "How do I invite creators?",
      answer: "Open Connect Your Creators, enter the creator's name and email, and send the invitation. To invite several at once, upload a CSV file.",
    },
    {
      question: "What does MTRLZD keep from a sale?",
      answer: "On each sale made in a video, you receive 85% at the moment of sale, and MTRLZD keeps a 15% marketplace fee.",
    },
    EMBED_FAQ,
    ANALYTICS_FAQ,
  ],
  publisher: [
    {
      question: "How do I find videos to publish?",
      answer: "Open Video Library and browse videos from creators. Click to select the ones you want, then add them to a playlist.",
    },
    {
      question: "How do I put videos on my website?",
      answer: "Open My Playlists, choose a playlist and copy its embed code, then paste the code into your website's HTML.",
    },
    {
      question: "How do I earn commission?",
      answer: `You earn commission when a viewer buys a product through a video on your pages. ${payoutSentence()} Set up your payout account under Settings.`,
    },
    ANALYTICS_FAQ,
  ],
};

const QUICK_LINKS: Record<Audience, QuickLink[]> = {
  creator: [
    { icon: Upload, label: "Upload Video", href: "/creator/my-videos" },
    { icon: Link2, label: "Affiliate Links", href: "/creator" },
    { icon: BarChart3, label: "Analytics", href: "/creator/analytics" },
    { icon: Code, label: "Embed Codes", href: "/creator/my-videos" },
  ],
  brand: [
    { icon: Package, label: "Product Inventory", href: "/brand/inventory" },
    { icon: Users, label: "Connect Your Creators", href: "/brand/creators" },
    { icon: BarChart3, label: "Analytics", href: "/brand/analytics" },
    { icon: Palette, label: "Brand Kit", href: "/brand/brand-kit" },
  ],
  publisher: [
    { icon: Library, label: "Video Library", href: "/affiliate/library" },
    { icon: ListVideo, label: "My Playlists", href: "/affiliate/playlists" },
    { icon: BarChart3, label: "Analytics", href: "/affiliate/analytics" },
    { icon: Wallet, label: "Payout Settings", href: "/affiliate/settings" },
  ],
};

export default function Help() {
  const [query, setQuery] = useState("");
  // Each portal has its own help route, so the path says who is reading.
  const [location] = useLocation();
  const audience: Audience = location.startsWith("/brand") ? "brand" : location.startsWith("/affiliate") ? "publisher" : "creator";
  const faqs = FAQS[audience];
  const quickLinks = QUICK_LINKS[audience];

  const q = query.trim().toLowerCase();
  const visibleFaqs = q
    ? faqs.filter(
        (f) => f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q),
      )
    : faqs;

  return (
    <div className="space-y-6 pb-24 md:pb-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Help Center</h1>
        <p className="text-muted-foreground mt-1">
          Find answers and get support for your video commerce journey
        </p>
      </div>

      {/* Filters the FAQ list below. Previously this input had no value and no
          onChange — typing in it did nothing at all. */}
      <div className="relative max-w-xl">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
        <Input
          placeholder="Search help articles..."
          className="pl-12 h-12 text-base"
          data-testid="input-search-help"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {quickLinks.map((link) => (
          <Link key={link.label} href={link.href}>
          <Card className="hover-elevate cursor-pointer h-full">
            <CardContent className="p-4 text-center">
              <div className="h-10 w-10 mx-auto rounded-lg bg-primary/10 flex items-center justify-center mb-2">
                <link.icon className="h-5 w-5 text-primary" />
              </div>
              <p className="font-medium text-sm">{link.label}</p>
            </CardContent>
          </Card>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <HelpCircle className="h-5 w-5 shrink-0" />
            Frequently Asked Questions
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Accordion type="single" collapsible className="w-full">
            {visibleFaqs.map((faq, index) => (
              <AccordionItem key={index} value={`faq-${index}`}>
                <AccordionTrigger className="text-left">
                  {faq.question}
                </AccordionTrigger>
                <AccordionContent className="text-muted-foreground">
                  {faq.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
          {visibleFaqs.length === 0 && (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No articles match "{query}". Try a different word, or email support below.
            </p>
          )}
        </CardContent>
      </Card>

      {/*
        This was three cards — "View Docs", "Watch Videos" and "Start Chat" —
        each a button with no onClick, two of them carrying an ExternalLink icon
        that promised navigation. There is no documentation site, no tutorials
        library and no live chat, so wiring them was not possible; offering them
        was the bug. Removed rather than faked. Email support is real, so that
        is what the page now offers, in the block below.
      */}
      <Card className="bg-gradient-to-r from-primary/10 to-chart-2/10 border-0">
        <CardContent className="p-6 flex flex-col sm:flex-row items-center gap-6">
          <div className="h-16 w-16 rounded-2xl bg-primary/20 flex items-center justify-center flex-shrink-0">
            <Mail className="h-8 w-8 text-primary" />
          </div>
          <div className="flex-1 text-center sm:text-left">
            <h3 className="font-semibold text-lg">Still need help?</h3>
            <p className="text-muted-foreground mt-1">
              Can't find what you're looking for? Email us and we'll come back to you.
            </p>
          </div>
          <Button className="rounded-full gap-2" asChild data-testid="button-contact-support">
            <a href={`mailto:${COMPANY.contactEmail}?subject=${encodeURIComponent("Materialized support request")}`}>
              <Mail className="h-4 w-4" />
              Email support
            </a>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
