// Drop-in icon shim: components named like lucide-react icons, implemented
// with Phosphor so the app gets Phosphor's duotone look without touching
// every import site. Each wrapper applies `weight="duotone"` by default,
// forwards className/size/color, and strips lucide-specific props.
import * as React from 'react';
import type { Icon, IconProps as PhosphorIconProps, IconWeight } from '@phosphor-icons/react';

// Lucide compatibility: Sidebar + any legacy spots type their icon prop as `LucideIcon`.
// Alias it to Phosphor's Icon type so those sites keep compiling.
export type LucideIcon = Icon;
import {
  Scan as PScan,
  Users as PUsers,
  CreditCard as PCreditCard,
  Camera as PCamera,
  UploadSimple as PUpload,
  EnvelopeSimple as PMail,
  Phone as PPhone,
  MapPin as PMapPin,
  FileText as PFileText,
  Globe as PGlobe,
  GraduationCap as PGraduationCap,
  PencilSimple as PEdit,
  CaretDown as PCaretDown,
  CaretRight as PCaretRight,
  Image as PImage,
  QrCode as PQrCode,
  Lock as PLock,
  List as PList,
  Sun as PSun,
  Moon as PMoon,
  Monitor as PMonitor,
  X as PX,
  FloppyDisk as PSave,
  User as PUser,
  Buildings as PBuildings,
  TrendUp as PTrendUp,
  TrendDown as PTrendDown,
  ArrowUpRight as PArrowUpRight,
  Calendar as PCalendar,
  Trophy as PTrophy,
  DownloadSimple as PDownload,
  SquaresFour as PSquaresFour,
  Question as PQuestion,
  ArrowLeft as PArrowLeft,
  ArrowRight as PArrowRight,
  MagnifyingGlass as PSearch,
  Bell as PBell,
  SignOut as PSignOut,
  CheckCircle as PCheckCircle,
  CircleNotch as PCircleNotch,
  ArrowUp as PArrowUp,
  ArrowDown as PArrowDown,
  ArrowsDownUp as PArrowsDownUp,
  Check as PCheck,
  Plus as PPlus,
  Minus as PMinus,
  DotsThree as PDotsThree,
  DotsThreeVertical as PDotsThreeVertical,
  Info as PInfo,
  Warning as PWarning,
  WarningCircle as PWarningCircle,
  Trash as PTrash,
  FileXls as PFileXls,
  Funnel as PFunnel,
  XCircle as PXCircle,
  Clock as PClock,
  Package as PPackage,
  List as PMenu,
  Sparkle as PSparkle,
} from '@phosphor-icons/react';

type LucideLikeProps = {
  size?: number | string;
  color?: string;
  className?: string;
  strokeWidth?: number | string;
  weight?: IconWeight;
  style?: React.CSSProperties;
  onClick?: React.MouseEventHandler<SVGSVGElement>;
  'aria-hidden'?: boolean;
  title?: string;
};

const make = (Comp: Icon, defaultWeight: IconWeight = 'duotone') => {
  const Wrapped = React.forwardRef<SVGSVGElement, LucideLikeProps>(
    ({ weight, strokeWidth: _strokeWidth, ...rest }, ref) => {
      // Strip Lucide's strokeWidth so it doesn't leak onto the SVG as a bogus attr.
      const phosphorProps: PhosphorIconProps = {
        ...(rest as PhosphorIconProps),
        weight: weight ?? defaultWeight,
      };
      return <Comp ref={ref} {...phosphorProps} />;
    }
  );
  Wrapped.displayName = `Icon(${Comp.displayName ?? 'anonymous'})`;
  return Wrapped as unknown as Icon;
};

// Lucide names on the left — Phosphor with duotone default on the right.
export const Scan = make(PScan);
export const Users = make(PUsers);
export const CreditCard = make(PCreditCard);
export const Camera = make(PCamera);
export const Upload = make(PUpload);
export const Mail = make(PMail);
export const Phone = make(PPhone);
export const MapPin = make(PMapPin);
export const FileText = make(PFileText);
export const Globe = make(PGlobe);
export const GraduationCap = make(PGraduationCap);
export const Edit = make(PEdit);
export const ChevronDown = make(PCaretDown, 'bold');
export const ChevronRight = make(PCaretRight, 'bold');
export const ImageIcon = make(PImage);
export const QrCode = make(PQrCode);
export const Lock = make(PLock);
export const List = make(PList, 'bold');
export const Sun = make(PSun);
export const Moon = make(PMoon);
export const Monitor = make(PMonitor);
export const X = make(PX, 'bold');
export const Save = make(PSave);
export const User = make(PUser);
export const Building = make(PBuildings);
export const Building2 = make(PBuildings);
export const TrendingUp = make(PTrendUp);
export const TrendingDown = make(PTrendDown);
export const ArrowUpRight = make(PArrowUpRight, 'bold');
export const Calendar = make(PCalendar);
// Re-export under the lucide "CalendarIcon" alias too.
export const CalendarIcon = make(PCalendar);
export const Trophy = make(PTrophy);
export const Download = make(PDownload);
export const LayoutDashboard = make(PSquaresFour);
export const HelpCircle = make(PQuestion);
export const ArrowLeft = make(PArrowLeft, 'bold');
export const ArrowRight = make(PArrowRight, 'bold');
export const Search = make(PSearch);
export const Bell = make(PBell);
export const LogOut = make(PSignOut);
export const CheckCircle2 = make(PCheckCircle);
export const Loader2 = make(PCircleNotch, 'bold');
export const ArrowUp = make(PArrowUp, 'bold');
export const ArrowDown = make(PArrowDown, 'bold');
export const ArrowUpDown = make(PArrowsDownUp, 'bold');
export const Check = make(PCheck, 'bold');
export const Plus = make(PPlus, 'bold');
export const Minus = make(PMinus, 'bold');
export const MoreHorizontal = make(PDotsThree, 'bold');
export const MoreVertical = make(PDotsThreeVertical, 'bold');
export const Info = make(PInfo);
export const AlertTriangle = make(PWarning);
export const AlertCircle = make(PWarningCircle);
export const Trash2 = make(PTrash);
export const FileSpreadsheet = make(PFileXls);
export const Filter = make(PFunnel);
export const CheckCircle = make(PCheckCircle);
export const XCircle = make(PXCircle);
export const Clock = make(PClock);
export const School = make(PGraduationCap);
export const Package = make(PPackage);
export const Menu = make(PMenu, 'bold');
export const Sparkles = make(PSparkle, 'fill');
