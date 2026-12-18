// This file is part of the MageObsidian - Default Theme project.
//
// SPDX-FileCopyrightText: 2026 Jeanmarcos Juarez
// SPDX-License-Identifier: MIT
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");
const withoutTwigComments = (source: string): string => source.replace(/\{#[\s\S]*?#\}/g, "");
const withoutCssComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, "");

describe("PDP buy form", () => {
    const forms = [
        "Magento_Catalog/templates/product/form/simple.twig",
        "Magento_Catalog/templates/product/form/downloadable.twig",
        "Magento_Catalog/templates/product/form/grouped.twig",
        "Magento_Catalog/templates/product/form/bundle.twig",
        "Magento_Catalog/templates/product/form/configurable/initial.twig",
    ];

    it.each(forms)("%s marks its form as the canonical buy form", (path) => {
        expect(read(path)).toMatch(/<form[^>]*data-buy-form\s+data-product-id="\{\{ (view\.getProductId\(\)|productId) \}\}"/);
    });

    it("resolves the form template through the registry instead of a type chain", () => {
        const view = withoutTwigComments(read("Magento_Catalog/templates/product/view.twig"));

        expect(view).toContain("include view.getFormTemplate()");
        expect(view).not.toMatch(/type_id/);
        expect(view).not.toMatch(/view\.is(Downloadable|Bundle)\(\)|elseif view\.is/);
    });

    it("hands the product id to the instant purchase island", () => {
        const view = read("Magento_Catalog/templates/product/view.twig");
        const island = view.slice(view.indexOf("InstantPurchaseButton"));

        expect(island).toMatch(/productId: view\.getProductId\(\)/);
    });

    it("feeds the configurable island its variant payloads", () => {
        const configurable = read("Magento_Catalog/templates/product/form/configurable.twig");

        expect(configurable).toContain("gallery.getVariantVideos()");
        expect(configurable).toContain("stock.getVariantStock()");
        expect(configurable).toContain("variantFpt.getJson()");
        for (const prop of ["variantFpt", "variantVideos", "variantStock"]) {
            expect(configurable).toMatch(new RegExp(`\\n    ${prop}: `));
        }
    });
});

describe("storefront wiring", () => {
    it("passes the registration flag to the mobile menu", () => {
        expect(read("Magento_Theme/templates/html/header/mobile-menu.twig")).toContain(
            "registrationEnabled: feature('registration')",
        );
    });

    it("keeps non-JS review pagination links", () => {
        const reviews = read("Magento_Review/templates/review/reviews.twig");

        expect(reviews).toContain('href="{{ reviews.getPageUrl(page)|escape_url }}"');
    });

    it("renders the checkout result details region from the success page", () => {
        const success = withoutTwigComments(read("Magento_Checkout/templates/checkout/success.twig"));
        const layout = read("Magento_Checkout/layout/checkout_onepage_success.xml");

        expect(success).toContain("child_html('checkout.result.details')");
        expect(layout).toContain('<move element="checkout.result.details" destination="checkout.success"/>');
    });

    it("attaches pickup details to the result region and to order emails only when the module is present", () => {
        const base = "MageObsidian_InventoryInStorePickup/layout/";

        expect(read(`${base}checkout_onepage_success.xml`)).toContain('referenceBlock name="checkout.result.details"');
        expect(read(`${base}sales_email_order_items.xml`)).toContain("OrderPickupDetails");
        expect(read(`${base}sales_email_order_shipment_items.xml`)).toContain("OrderPickupDetails");
        expect(read("MageObsidian_InventoryInStorePickup/templates/checkout/pickup-details.twig")).toContain(
            "getForLastOrder()",
        );
    });
});

describe("dialog notices", () => {
    it("declares a notice region in the filter panel dialog before its content", () => {
        const view = read("Magento_LayeredNavigation/templates/layer/view.twig");
        const dialog = view.slice(view.indexOf("<dialog"), view.indexOf("</dialog>"));

        expect(dialog).toContain('<div data-dialog-notices role="alert"></div>');
        expect(dialog.indexOf("data-dialog-notices")).toBeLessThan(dialog.indexOf('<nav class="ln"'));
    });
});

describe("order communications", () => {
    it("renders order and item gift messages in the order email without empty containers", () => {
        const items = read("Magento_Sales/templates/email/items.twig");
        const partial = read("Magento_Sales/templates/email/gift-message.twig");

        expect(items).toContain("giftMessage.getOrderMessageView(order)");
        expect(items).toContain("giftMessage.getItemMessageView(item)");
        expect(partial.trimStart().split("#}")[1].trimStart()).toMatch(/^\{% if message %\}/);
    });

    it("renders pickup details in order and shipment emails", () => {
        expect(read("Magento_Sales/templates/email/items.twig")).toContain("pickupDetails.getForOrder(order)");
        expect(read("Magento_Sales/templates/email/shipment/items.twig")).toContain("pickupDetails.getForOrder(order)");
    });

    it("groups bundle selections by option label in the order view and the order email", () => {
        expect(read("Magento_Sales/templates/order/items/item-options.twig")).toContain("getGroupedChildren(item)");
        expect(read("Magento_Sales/templates/email/items/order/bundle.twig")).toContain("getGroupedChildren(parent)");
        expect(read("MageObsidian_Sales/layout/sales_email_order_renderers.xml")).toContain('name="item_options_vm"');
    });

    it.each([
        ["Magento_Sales/templates/account/order-view.twig", "canShowAction(order, 'reorder')", "canShowAction(order, 'cancel')"],
        ["Magento_Sales/templates/account/order-history.twig", "canShowAction(order, 'reorder')", "canShowAction(order, 'cancel')"],
        ["Magento_Sales/templates/account/dashboard-orders.twig", "canShowAction(latest, 'reorder')", "canShowAction(latest, 'cancel')"],
    ])("%s hides actions rejected for received orders", (path, reorder, cancel) => {
        const template = read(path);

        expect(template).toContain(reorder);
        expect(template).toContain(cancel);
    });

    it.each([
        "Magento_Sales/templates/account/order-totals.twig",
        "Magento_Checkout/templates/cart/totals.twig",
    ])("%s consumes the policy-arranged totals without re-sorting them", (path) => {
        const template = withoutTwigComments(read(path));

        expect(template).toContain("block.getTotals()");
        expect(template).not.toMatch(/\|\s*(sort|reverse)\b/);
    });
});

describe("branded email stylesheets", () => {
    const sheets = ["web/css/email.css", "web/css/email-inline.css"];

    it.each(sheets)("%s has no unresolved custom properties or build directives", (path) => {
        const css = withoutCssComments(read(path));

        expect(css).not.toContain("var(");
        expect(css).not.toContain(":root");
        expect(css).not.toContain("@import");
        expect(css).not.toContain("@apply");
        expect(css).not.toMatch(/(^|[;{\s])--[a-z0-9-]+\s*:/i);
        expect(css.split("{").length).toBe(css.split("}").length);
    });

    it("keeps media queries out of the inlined sheet and in the head sheet", () => {
        expect(read("web/css/email-inline.css")).not.toContain("@media");
        expect(read("web/css/email.css")).toMatch(/@media\s+only\s+screen\s+and\s+\(max-width:\s*\d+px\)/);
    });

    it("carries the MageObsidian brand tokens as concrete colours", () => {
        const inline = withoutCssComments(read("web/css/email-inline.css"));
        const theme = read("web/css/theme.source.css");
        const accent = theme.match(/--color-accent:\s*(#[0-9a-f]{6})/i)?.[1] ?? "";
        const ink = theme.match(/--color-ink:\s*(#[0-9a-f]{6})/i)?.[1] ?? "";

        expect(accent).not.toBe("");
        expect(inline.toLowerCase()).toContain(accent.toLowerCase());
        expect(inline.toLowerCase()).toContain(ink.toLowerCase());
        expect(inline).not.toContain("#303f9f");
    });

    it("styles the classes the order email templates emit", () => {
        const inline = read("web/css/email-inline.css");

        for (const selector of [".gift-message", ".gift-message-order", ".pickup-details", ".bundle-group-title", ".bundle-group-selection"]) {
            expect(inline).toContain(selector);
        }
    });
});

describe("native header", () => {
    const wrapped: Array<[string, string]> = [
        ["Magento_Theme/templates/html/header/primary-nav.twig", "Magento_Theme::html/header/native/primary-nav.twig"],
        ["Magento_Theme/templates/html/header/mobile-menu.twig", "Magento_Theme::html/header/native/mobile-menu.twig"],
        ["Magento_Theme/templates/html/header/cart-count.twig", "Magento_Theme::html/header/native/cart-count.twig"],
        ["Magento_Theme/templates/html/header/wishlist-count.twig", "Magento_Theme::html/header/native/wishlist-count.twig"],
        ["Magento_Theme/templates/html/header/compare-count.twig", "Magento_Theme::html/header/native/compare-count.twig"],
        ["Magento_Customer/templates/html/account-menu.twig", "Magento_Customer::html/native/account-menu.twig"],
    ];
    const natives = [
        "Magento_Theme/templates/html/header/native/primary-nav.twig",
        "Magento_Theme/templates/html/header/native/mobile-menu.twig",
        "Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig",
        "Magento_Theme/templates/html/header/native/cart-count.twig",
        "Magento_Theme/templates/html/header/native/wishlist-count.twig",
        "Magento_Theme/templates/html/header/native/compare-count.twig",
        "Magento_Customer/templates/html/native/account-menu.twig",
    ];
    const native = (path: string): string => withoutTwigComments(read(path));
    const css = (): string => withoutCssComments(read("web/css/theme.source.css"));

    it.each(wrapped)("%s picks the native markup by header mode and keeps the 4.5 markup in the other branch", (path, include) => {
        const source = read(path);
        const [nativeBranch, islandsBranch] = source.split("{% else %}");

        expect(nativeBranch).toContain("headerMode and headerMode.isNative()");
        expect(nativeBranch).toContain(`include '${include}' with { block: block } only`);
        expect(islandsBranch).toContain("render_vue(");
        expect(source.trimEnd().endsWith("{% endif %}")).toBe(true);
    });

    it.each(natives)("%s mounts no Vue island and carries no inline script, style or handler", (path) => {
        const source = native(path);

        expect(source).not.toMatch(/render_vue|island_list|island_if|data-mage-island|<script|\bstyle="|\son[a-z]+="/);
    });

    it.each(natives)("%s ships no comment beyond the license header", (path) => {
        expect(read(path).match(/\{#/g)).toHaveLength(1);
    });

    it("pairs every desktop trigger with a popover panel and keeps the category link separate", () => {
        const source = native("Magento_Theme/templates/html/header/native/primary-nav.twig");

        expect(source).toMatch(/popovertarget="nav-panel-\{\{ loop\.index0 \}\}"/);
        expect(source).toMatch(/<ul id="nav-panel-\{\{ loop\.index0 \}\}" popover="auto"/);
        expect(source).toContain('popovertarget="nav-more-panel"');
        expect(source).toContain('<ul id="nav-more-panel" popover="auto"');
        expect(source).toMatch(/<a href="\{\{ link\.url\|escape_url \}\}"[^>]*>\{\{ link\.label \}\}<\/a>\s*<button type="button" data-layer-trigger/);
        expect(source).not.toContain("aria-haspopup");
    });

    it("budgets the split trigger width in NavOverflow so categories never overflow onto the account links", () => {
        const source = native("Magento_Theme/templates/html/header/native/primary-nav.twig");

        expect(source).toContain("chevron: 24");
    });

    it("keeps the overflow contract of NavOverflow", () => {
        const source = native("Magento_Theme/templates/html/header/native/primary-nav.twig");

        expect(source).toContain('data-nav-index="{{ loop.index0 }}"');
        expect(source).toContain('data-nav-overflow-index="{{ loop.index0 }}"');
        expect(source).toContain("data-nav-more");
        expect(source).toContain("block.getOverflow().getStyle(links");
    });

    it("keeps only the trigger button inside the header", () => {
        const source = native("Magento_Theme/templates/html/header/native/mobile-menu.twig");

        expect(source).toContain('<div class="lg:hidden">');
        expect(source).toContain('data-dialog-open command="show-modal" commandfor="mobile-menu" aria-haspopup="dialog"');
        expect(source).toContain("js/header-layers");
        expect(source).not.toMatch(/<dialog|getNavigation|getStoreSwitcher|getCurrencySwitcher|getAccountState|section-bindings|switch-actions/);
    });

    it("renders the mobile menu as a modal dialog invoked by command, with the notice region", () => {
        const source = native("Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig");

        expect(source).toContain('<dialog id="mobile-menu"');
        expect(source).toContain("data-layer-dialog");
        expect(source).toContain('closedby="any"');
        expect(source).toContain('<div data-dialog-notices role="alert"></div>');
        expect(source).toContain('command="close" commandfor="mobile-menu"');
        expect(source).not.toMatch(/aria-modal|role="dialog"/);
    });

    it("builds the mobile accordion from buttons that control a hidden region", () => {
        const source = native("Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig");

        expect(source).toMatch(/data-accordion-toggle aria-controls="mobile-menu-section-\{\{ loop\.index0 \}\}" aria-expanded="false"/);
        expect(source).toMatch(/<ul id="mobile-menu-section-\{\{ loop\.index0 \}\}"[^>]*\shidden>/);
    });

    it("never writes a shopper's data into cacheable markup", () => {
        const account = native("Magento_Customer/templates/html/native/account-menu.twig");
        const menu = native("Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig");
        const trigger = native("Magento_Theme/templates/html/header/native/mobile-menu.twig");

        expect(account).toContain('data-section-text="customer:firstname"');
        expect(account).not.toMatch(/firstname\s*\}\}|customer\.|getCustomer|session/i);
        expect(menu).not.toMatch(/firstname|getCustomer|session/i);
        expect(trigger).not.toMatch(/firstname|getCustomer|session/i);
    });

    it("ships both account variants and lets data-mo-auth pick one", () => {
        const account = native("Magento_Customer/templates/html/native/account-menu.twig");

        expect(account).toContain('class="account-guest');
        expect(account).toContain('class="account-auth');
        expect(css()).toMatch(/:root\[data-mo-auth="1"\] \.account-auth \{\s*display: inline-flex;/);
        expect(css()).toMatch(/:root:not\(\[data-mo-auth="1"\]\) \.account-guest \{\s*display: inline-flex;/);
        expect(css()).toMatch(/:root\[data-mo-auth="1"\] \.account-guest-list \{\s*display: none;/);
    });

    it("binds the counters to customer sections instead of mounting islands", () => {
        const cart = native("Magento_Theme/templates/html/header/native/cart-count.twig");
        const wishlist = native("Magento_Theme/templates/html/header/native/wishlist-count.twig");
        const compare = native("Magento_Theme/templates/html/header/native/compare-count.twig");

        expect(cart).toContain('data-section-count="cart:summary_count"');
        expect(cart).toContain('data-section-busy="cart"');
        expect(wishlist).toContain('data-section-count="wishlist:saved"');
        expect(compare).toContain('data-section-count="compare-products:items"');
        for (const source of [cart, wishlist, compare]) {
            expect(source).toContain("{count} ");
            expect(source).toContain("js/section-bindings");
        }
    });

    it("ships the badge without the hidden attribute and lets CSS govern its first paint", () => {
        for (const kind of ["cart", "wishlist", "compare"]) {
            const source = native(`Magento_Theme/templates/html/header/native/${kind}-count.twig`);

            expect(source).toMatch(/data-section-count="[^"]+"><\/span>/);
            expect(source).not.toMatch(/mo-badge[^>]*\shidden/);
            expect(css()).toContain(`:root[data-mo-count-${kind}="1"] .${kind}-count__badge:empty`);
        }
        expect(native("Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig")).not.toMatch(/mo-badge[^>]*\shidden/);
        expect(css()).toMatch(/\.mo-badge:empty \{\s*display: none;/);
    });

    it("adopts the nav overflow styles synchronously right after the primary nav", () => {
        expect(read("Magento_Theme/templates/html/header.twig")).toMatch(/child_html\('primary_nav'\) \}\}\s*\{\{ adopt_fragment_styles\(\) \}\}/);
    });

    it.each([
        "Magento_Theme/templates/html/header/native/primary-nav.twig",
        "Magento_Theme/templates/html/header/native/cart-count.twig",
        "Magento_Theme/templates/html/header/native/wishlist-count.twig",
        "Magento_Theme/templates/html/header/native/compare-count.twig",
        "Magento_Theme/templates/html/header/native/mobile-menu.twig",
        "Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig",
        "Magento_Search/templates/search-form/native.twig",
        "Magento_Customer/templates/html/native/account-menu.twig",
        "Magento_Theme/templates/html/header/appearance-switcher.twig",
        "Magento_Theme/templates/html/header/switcher.twig",
    ])("%s renders every header icon inline", (path) => {
        const calls = withoutTwigComments(read(path)).match(/hero_icon\([^)]*\)/g) ?? [];

        expect(calls.length).toBeGreaterThan(0);
        for (const call of calls) {
            expect(call).toMatch(/, true\)$/);
        }
    });

    it("reserves a stable box for the text wordmark", () => {
        const logo = read("Magento_Theme/templates/html/header/logo.twig");

        expect(logo).toMatch(/class="inline-block min-w-\[7em\] whitespace-nowrap[^"]*leading-none/);
    });

    it("blocks the first render on the header end anchor only in native mode with a header container", () => {
        const expectTpl = read("Magento_Theme/templates/html/head/header-expect.twig");
        expect(expectTpl).toContain("headerMode.isNative()");
        expect(expectTpl).toContain("header.container");
        expect(expectTpl).toContain('<link rel="expect" href="#obsidian-header-end" blocking="render">');
        expect(read("Magento_Theme/layout/default.xml")).toContain('Magento_Theme::html/head/header-expect.twig');
        expect(withoutTwigComments(read("Magento_Theme/templates/html/header.twig")).trimEnd()).toMatch(/<span id="obsidian-header-end" hidden><\/span>$/);
        expect(withoutTwigComments(read("Magento_Theme/templates/html/header-checkout.twig")).trimEnd()).toMatch(/<span id="obsidian-header-end" hidden><\/span>$/);
    });

    it("gives every header block and the toast host the header mode through the layout", () => {
        const layout = read("Magento_Theme/layout/default.xml");

        expect(layout.match(/name="header_mode" xsi:type="object">MageObsidian\\Storefront\\ViewModel\\HeaderMode</g)).toHaveLength(9);
        expect(layout).toContain('<referenceBlock name="obsidian.account_menu">');
    });

    it("mounts the mobile dialog at the end of the body, after the main content and the header end anchor", () => {
        const layout = read("Magento_Theme/layout/default.xml");
        const bodyEnd = layout.slice(layout.indexOf('<referenceContainer name="before.body.end">'));
        const dialogBlock = bodyEnd.match(/<block [^>]*name="obsidian\.mobile_menu_dialog"[\s\S]*?<\/block>/)?.[0] ?? "";
        const headerBlock = layout.slice(0, layout.indexOf('<referenceContainer name="before.body.end">'));

        expect(dialogBlock).toContain('class="MageObsidian\\Storefront\\Block\\Navigation"');
        expect(dialogBlock).toContain('template="Magento_Theme::html/header/native/mobile-menu-dialog.twig"');
        expect(dialogBlock).toContain('ttl="3600"');
        for (const argument of ["navigation", "max_depth", "store_switcher", "currency_switcher", "account_state", "header_mode"]) {
            expect(dialogBlock).toContain(`name="${argument}"`);
        }
        expect(dialogBlock).toContain("MageObsidian\\Storefront\\ViewModel\\HeaderMode");
        expect(headerBlock).not.toContain("obsidian.mobile_menu_dialog");
        expect(headerBlock).toContain('name="obsidian.mobile_menu"');
    });

    it("renders the mobile dialog only in native mode and leaves islands mode to the header island", () => {
        const dialog = read("Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig");
        const wrapper = read("Magento_Theme/templates/html/header/mobile-menu.twig");

        expect(withoutTwigComments(dialog).trimStart()).toMatch(/^\{% set headerMode = block\.getHeaderMode\(\) %\}\s*\{% if headerMode and headerMode\.isNative\(\) %\}/);
        expect(dialog.trimEnd().endsWith("{% endif %}")).toBe(true);
        expect(dialog).toContain("js/header-layers");
        expect(dialog).toContain("js/section-bindings");
        expect(dialog).toContain("js/switch-actions");
        expect(wrapper).toContain("MageObsidian_Storefront::navigation/MobileMenu");
    });

    it("drops the mobile dialog on checkout together with the mobile menu trigger", () => {
        const layout = read("Magento_Checkout/layout/checkout_index_index.xml");

        expect(layout).toContain('<referenceBlock name="obsidian.mobile_menu" remove="true"/>');
        expect(layout).toContain('<referenceBlock name="obsidian.mobile_menu_dialog" remove="true"/>');
    });

    it("styles panels with a starting style, anchors behind a feature query and reduced motion", () => {
        const styles = css();

        expect(styles).toContain("@starting-style");
        expect(styles).toContain("@supports (position-area: bottom span-right)");
        expect(styles).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.layer-panel \{/);
        expect(styles).toMatch(/\.layer-panel:not\(\[data-layer-measured\]\) \{[^}]*position-area: bottom span-right/);
    });

    it("hides panels and their triggers where the browser has no Popover API", () => {
        expect(css()).toMatch(/@supports not selector\(:popover-open\) \{[^@]*\.layer-panel,\s*\.layer-trigger,\s*\[data-nav-more\] \{\s*display: none !important;/);
    });

    it("animates the mobile dialog only when motion is welcome", () => {
        const styles = css();

        expect(styles).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.mobile-menu \{\s*translate: -100% 0;/);
        expect(styles).toMatch(/\.mobile-menu \{[^}]*position: fixed;/);
    });
});

describe("island strategies of the pages without interaction", () => {
    const sidebars: Array<[string, string]> = [
        ["Magento_Catalog/templates/product/compare/sidebar.twig", "section:compare-products"],
        ["Magento_Wishlist/templates/sidebar.twig", "section:wishlist"],
        ["Magento_Sales/templates/reorder/sidebar.twig", "section:last-ordered-items"],
    ];

    it.each(sidebars)("%s waits for its customer section", (path, strategy) => {
        expect(withoutTwigComments(read(path)).trimEnd()).toContain(`}, '${strategy}') }}`);
    });

    it("mounts the shipping estimator on interaction with its heading rendered by the server", () => {
        const source = withoutTwigComments(read("Magento_Checkout/templates/cart/page.twig"));

        expect(source).toContain("}, 'interaction', estimatorShell) }}");
        expect(source).toMatch(/<details[^>]*data-shipping-estimator><summary[^>]*>\{\{ __\('Estimate Shipping and Tax'\) \}\}<\/summary><\/details>/);
    });

    it("does not mount the gift options eagerly", () => {
        const source = withoutTwigComments(read("Magento_Checkout/templates/cart/page.twig"));
        const island = source.slice(source.indexOf("GiftOptions"));

        const closing = island.match(/\}, (true|'[a-z]+')\) \}\}/);

        expect(closing?.[1]).toBe("'visible'");
    });

    it("mounts the instant purchase button only once its customer section reports a purchase", () => {
        const source = withoutTwigComments(read("Magento_Catalog/templates/product/view.twig"));
        const island = source.slice(source.indexOf("InstantPurchaseButton"));

        expect(island).toContain("}, 'section:instant-purchase') }}");
    });
});

describe("minicart", () => {
    const entry = (): string => withoutTwigComments(read("Magento_Checkout/templates/cart/mini-cart.twig"));
    const native = (): string => withoutTwigComments(read("Magento_Checkout/templates/cart/mini-cart/native.twig"));

    it("keeps the islands drawer for the islands header and renders the dialog only for the native one", () => {
        const source = entry();

        expect(source).toContain("headerMode.isNative()");
        expect(source).toContain("Magento_Checkout::cart/mini-cart/native.twig");
        expect(source).toContain("cart/MiniCart'");
        expect(source).toMatch(/\}, true\) \}\}/);
    });

    it("renders nothing in the native header when the store switched the minicart off", () => {
        expect(entry()).toMatch(/isNative\(\) %\}\s*\{% if settings\.isEnabled\(\) %\}/);
    });

    it("declares the dialog contract: notices region, layer dialog, live region and server links", () => {
        const source = native();

        expect(source).toContain('<div data-dialog-notices role="alert"></div>');
        expect(source).toContain("data-layer-dialog");
        expect(source).toContain("data-minicart-dialog");
        expect(source).toContain("data-minicart-live");
        expect(source).toContain("data-minicart-checkout");
        expect(source).toContain("{{ __('View bag') }}");
        expect(source).toContain("{{ __('Checkout') }}");
        expect(source).toContain('data-section-count="cart:summary_count"');
        expect(source).toContain('data-section-price="cart:subtotal"');
    });

    it("mounts the panel on interaction without preloading it, with a skeleton that reserves its height", () => {
        const source = native();

        expect(source).toContain("}, 'interaction', skeleton) }}");
        expect(source).toContain("minicart-skeleton");
        expect(read("web/css/theme.source.css")).toMatch(/\.minicart-skeleton \{\s*min-height: 18rem/);
    });

    it("loads the shell, the layers and the section bindings, and hands third-party footer links to both renderings", () => {
        const source = native();

        for (const script of ["Storefront::js/header-layers", "Storefront::js/section-bindings", "Checkout::js/minicart-shell"]) {
            expect(source).toContain(`script('MageObsidian_${script}')`);
        }
        expect(source).toContain("settings.getFooterItems()");
        expect(source).toContain("footerItems: footerItems");
    });

    it("keeps the header trigger a plain link to the cart page", () => {
        const header = read("Magento_Theme/templates/html/header.twig");

        expect(header).toMatch(/<a href="\{\{ block\.getUrl\('checkout\/cart'\) \}\}" data-minicart-trigger/);
    });
});

describe("demo branding", () => {
    const brandingTemplates = [
        "Magento_Theme/templates/html/header/logo.twig",
        "Magento_Theme/templates/html/header-checkout.twig",
        "Magento_Theme/templates/html/header/mobile-menu.twig",
        "Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig",
        "Magento_Theme/templates/html/footer.twig",
    ];
    const brandingVars = (): Record<string, string> =>
        Object.fromEntries(
            [...read("etc/view.xml").matchAll(/<var name="(\w+)">([^<]*)<\/var>/g)].map(([, name, value]) => [name, value.trim()]),
        );

    it.each(["name", "header_tagline", "footer_tagline", "footer_note", "copyright"])(
        "ships a neutral default for the %s variable",
        (name) => {
            expect(brandingVars()[name]).toBe("");
        },
    );

    it.each(brandingTemplates)("%s falls back to the configured store name", (path) => {
        expect(withoutTwigComments(read(path))).toContain(
            "block.getVar('branding/name', 'Magento_Theme') ?: config('general/store_information/name')",
        );
    });

    it("keeps demo copy out of the structural templates and the theme manifest", () => {
        const sources = [...brandingTemplates, "Magento_Theme/templates/html/header.twig", "Magento_Theme/templates/html/footer-checkout.twig", "etc/view.xml"].map(
            (path) => withoutTwigComments(read(path)),
        );

        for (const source of sources) {
            expect(source).not.toMatch(/AW25|Powered by MageObsidian|Outerwear and tailoring|Cut in Porto/);
            expect(source).not.toMatch(/>\s*OBSIDIAN\s*</);
        }
    });

    it("derives the checkout and default footer copyright from the brand when no copyright is set", () => {
        const footer = withoutTwigComments(read("Magento_Theme/templates/html/footer.twig"));
        const checkout = withoutTwigComments(read("Magento_Theme/templates/html/footer-checkout.twig"));

        expect(footer).toContain("__('© %1', brand)");
        expect(checkout).toContain("__('© %1', brand)");
    });

    it("wires the store switcher view model into the logo and checkout header blocks for the store view name fallback", () => {
        const layout = read("Magento_Theme/layout/default.xml");
        const logoBlock = layout.match(/<referenceBlock name="logo"[\s\S]*?<\/referenceBlock>/)?.[0] ?? "";
        const headerBlock = layout.match(/<referenceBlock name="header-content"[\s\S]*?<\/arguments>/)?.[0] ?? "";

        expect(logoBlock).toContain(
            '<argument name="store_switcher" xsi:type="object">MageObsidian\\Storefront\\ViewModel\\StoreSwitcher</argument>',
        );
        expect(headerBlock).toContain(
            '<argument name="store_switcher" xsi:type="object">MageObsidian\\Storefront\\ViewModel\\StoreSwitcher</argument>',
        );
    });

    it.each([
        "Magento_Theme/templates/html/header/logo.twig",
        "Magento_Theme/templates/html/header-checkout.twig",
    ])("%s falls back from empty brand to the store view name and then translatable Home without an empty dash label", (path) => {
        const source = withoutTwigComments(read(path));

        expect(source).not.toContain("__('%1 — home', brand)");
        expect(source).not.toContain(">{{ brand }}</a>");
        expect(source).toContain("{% set stores = block.getStoreSwitcher() %}");
        expect(source).toContain("brand ?: (stores ? stores.getCurrentLabel()|default|trim : '')");
        expect(source).toContain("storeName ? __('%1 — home', storeName) : __('Home')");
        expect(source).toContain(">{{ storeName ?: __('Home') }}</a>");
    });

    it("uses the empty-brand fallback for the configured image logo aria-label when logo alt text is empty", () => {
        const logo = withoutTwigComments(read("Magento_Theme/templates/html/header/logo.twig"));

        expect(logo).toContain('aria-label="{{ (alt ?: homeLabel)|escape_html_attr }}"');
    });

    it.each([
        "Magento_Theme/templates/html/header/mobile-menu.twig",
        "Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig",
    ])("%s falls back from empty brand to the store view name and then translatable Home", (path) => {
        const source = withoutTwigComments(read(path));

        expect(source).toContain("(stores ? stores.getCurrentLabel()|default|trim : '') ?: __('Home')");
    });

    it("translates the Home fallback label in the shipped locale catalogs", () => {
        expect(read("i18n/en_US.csv").split("\n")).toContain('"Home","Home"');
        expect(read("i18n/es_ES.csv").split("\n")).toContain('"Home","Inicio"');
    });

    it("omits the copyright element in the default and checkout footers when neither copyright nor brand is available", () => {
        const footer = withoutTwigComments(read("Magento_Theme/templates/html/footer.twig"));
        const checkout = withoutTwigComments(read("Magento_Theme/templates/html/footer-checkout.twig"));

        for (const source of [footer, checkout]) {
            expect(source).not.toMatch(/<span>\{\{\s*copyright\b/);
            expect(source).toMatch(/\{%\s*if copyrightText\s*%\}\s*<span>\{\{\s*copyrightText\s*\}\}<\/span>\s*\{%\s*endif\s*%\}/);
        }
        expect(footer).toMatch(/\{%\s*if copyrightText or footerNote\s*%\}/);
        expect(footer).toMatch(/\{%\s*if brand\s*%\}\s*<div[^>]*>\{\{\s*brand\s*\}\}<\/div>\s*\{%\s*endif\s*%\}/);
    });
});
describe("generated assets", () => {
    it("ignores the critical CSS the CLI extracts from a live store, which is environment specific", () => {
        expect(read(".gitignore").split("\n")).toContain("web/critical/");
    });
});
describe("island identifiers", () => {
    it("names every render_vue component without the implied components/ prefix", () => {
        const templates = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(
            (path) => path.endsWith(".twig") && !path.startsWith("node_modules"),
        );
        const prefixed = templates.filter((path) => /render_vue\(\s*'[A-Za-z]+_[A-Za-z]+::components\//.test(read(path)));

        expect(prefixed).toEqual([]);
    });
});
