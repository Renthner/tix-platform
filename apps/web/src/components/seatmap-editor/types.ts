import type { PublicSymbol, SeatMapDocument, SymbolKind } from '@tix/shared';

/** Symbol from the SVG library offered in the editor (seat shapes / element icons). */
export interface EditorSymbol extends PublicSymbol {
  name: string;
  kind: SymbolKind;
}

/** Contract between the editor page (server) and the client editor. */
export interface SeatMapEditorProps {
  seatMapId: string;
  kind: 'TEMPLATE' | 'EVENT';
  initialDocument: SeatMapDocument;
  /** Price categories of the event (empty for templates). */
  categories: { id: string; name: string; color: string }[];
  /** Venue name (template) or event title (event map). */
  title: string;
  /** Locale-independent admin path to return to. */
  backHref: string;
  /** List above `backHref` in the breadcrumb trail ("Venues", "Events"). */
  parent?: { label: string; href: string };
  /** Metres per plan pixel of the default 3D mapping (fits 3D object footprints to their model); absent = 1 px = 1 cm. */
  view3dScale?: { scaleX: number; scaleY: number };
  /** Complete symbol library (both kinds). */
  symbols: EditorSymbol[];
  /** Content language switch: base language, edited language and completeness per language. */
  translation?: {
    baseLocale: string;
    /** Language being edited; equals `baseLocale` for the normal editor. */
    editLocale: string;
    options: { locale: string; done: number; total: number }[];
  };
}
