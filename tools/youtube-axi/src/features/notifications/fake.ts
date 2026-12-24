import type { Fake } from "axi-site-kit/testing";
import { deskOf, type YouTube } from "../../../test/e2e/youtube.ts";

/** The bell: opening its list sets its number to 0, as on the page. */
export default function install(fake: Fake): YouTube {
  const { world, read } = deskOf(fake);
  read("notifications", ({ ctoken }) => {
    world.unseen = 0;
    if (ctoken) return { actions: [{ appendContinuationItemsAction: { continuationItems: world.notices.slice(2).map((one) => ({ notificationRenderer: one })) } }] };
    const items = world.notices.length ? [...world.notices.slice(0, 2).map((one) => ({ notificationRenderer: one })), { continuationItemRenderer: { continuationEndpoint: { getNotificationMenuEndpoint: { ctoken: "bell:2" } } } }] : [{ backgroundPromoRenderer: { title: { runs: [{ text: "Your notifications live here" }] } } }];
    return { actions: [{ openPopupAction: { popup: { multiPageMenuRenderer: { sections: [{ multiPageMenuNotificationSectionRenderer: { items } }] } } } }] };
  });
  read("unseen", () => ({ actions: [{ updateNotificationsUnseenCountAction: { unseenCount: world.unseen } }] }));
  return world;
}
