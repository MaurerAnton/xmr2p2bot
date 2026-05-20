import { HasTelegram } from '../bot/start';
import { User, Order } from '../models';
import { cancelShowDeposit, cancelAddInvoice } from '../bot/commands';
import * as messages from '../bot/messages';
import { getUserI18nContext, depositExpirationInSecs } from '../util';
import { logger } from '../logger';
import { CommunityContext } from '../bot/modules/community/communityContext';
import * as OrderEvents from '../bot/modules/events/orders';
import { PerOrderIdMutex } from '../ln/subscribe_invoice';

const cancelOrders = async (bot: HasTelegram) => {
  try {
    const depositTime = new Date();
    depositTime.setSeconds(
      depositTime.getSeconds() -
        Number(process.env.DEPOSIT_EXPIRATION_WINDOW),
    );
    // We get the orders where the seller didn't pay the deposit before expired
    // or where the buyer didn't add the invoice
    const waitingPaymentOrders = await Order.find({
      $or: [{ status: 'WAITING_DEPOSIT' }, { status: 'WAITING_BUYER_ADDRESS' }],
      $and: [
        {
          taken_at: { $lte: depositTime },
          $or: [
            { invoice_held_at: { $eq: null } },
            { invoice_held_at: { $lte: depositTime } },
          ],
        },
      ],
    });
    for (const order of waitingPaymentOrders) {
      if (order.status === 'WAITING_DEPOSIT') {
        await PerOrderIdMutex.instance.runExclusive(
          String(order._id),
          async () => {
            const updatedOrder = await Order.findById(order._id);
            // In the case the orderId was modified then we don't cancel the order
            if (!updatedOrder || updatedOrder.status !== 'WAITING_DEPOSIT')
              return;
            await cancelShowDeposit(
              bot as CommunityContext,
              updatedOrder,
              true,
            );
          },
        );
      } else {
        await cancelAddInvoice(bot as CommunityContext, order, true);
      }
    }
    // We get the expired order where the seller sent the pico but never released the order
    // In this case we use another time field, `invoice_held_at` is the time when the
    // seller sent the money to the deposit, this is an important moment cause
    // we don't want to have a CLTV timeout
    let orderTime = new Date();
    const depositExpiration = depositExpirationInSecs();
    orderTime.setSeconds(
      orderTime.getSeconds() - depositExpiration.expirationTimeInSecs,
    );
    const activeOrders = await Order.find({
      invoice_held_at: { $lte: orderTime },
      $or: [
        {
          status: 'FIAT_SENT',
        },
      ],
      admin_warned: false,
    });
    for (const order of activeOrders) {
      const buyerUser = await User.findOne({ _id: order.buyer_id });
      const sellerUser = await User.findOne({ _id: order.seller_id });
      if (buyerUser === null || sellerUser === null) return;
      const i18nCtxBuyer = await getUserI18nContext(buyerUser);
      const i18nCtxSeller = await getUserI18nContext(sellerUser);
      // Instead of cancel this order we should send this to the admins
      // and they decide what to do
      await messages.expiredOrderMessage(
        bot,
        order,
        buyerUser,
        sellerUser,
        i18nCtxBuyer,
      );
      // We send messages about the expired order to each party
      await messages.toBuyerExpiredOrderMessage(bot, buyerUser, i18nCtxBuyer);
      await messages.toSellerExpiredOrderMessage(
        bot,
        sellerUser,
        i18nCtxSeller,
      );
      order.admin_warned = true;
      await order.save();
    }
    // ==============================
    // Now we cancel orders expired
    // ==============================
    orderTime = new Date();
    let orderExpirationTime = Number(
      process.env.ORDER_PUBLISHED_EXPIRATION_WINDOW,
    );
    orderExpirationTime = orderExpirationTime + orderExpirationTime * 0.2;
    orderTime.setSeconds(orderTime.getSeconds() - orderExpirationTime);
    const expiredOrders = await Order.find({
      invoice_held_at: { $lte: orderTime },
      $or: [
        {
          status: 'ACTIVE',
        },
        {
          status: 'FIAT_SENT',
        },
      ],
    });
    for (const order of expiredOrders) {
      order.status = 'EXPIRED';
      await order.save();
      OrderEvents.orderUpdated(order);
      logger.info(`Order Id ${order.id} expired!`);
    }
  } catch (error) {
    logger.error(error);
  }
};

export default cancelOrders;
