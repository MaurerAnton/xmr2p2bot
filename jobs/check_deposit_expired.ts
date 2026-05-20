import { HasTelegram } from '../bot/start';
import { Order, User, Dispute } from '../models';
import { depositExpirationInSecs, getUserI18nContext } from '../util';
import { logger } from '../logger';
import { cancelDeposit } from '../ln';
import { PerOrderIdMutex } from '../ln/subscribe_invoice';
import * as OrderEvents from '../bot/modules/events/orders';
import * as messages from '../bot/messages';

const checkDepositExpired = async (bot: HasTelegram) => {
  try {
    const depositExpiration = depositExpirationInSecs();
    const expirationTimeInMs =
      depositExpiration.expirationTimeInSecs * 1000;
    const now = new Date();
    const holdExpiredBefore = new Date(now.getTime() - expirationTimeInMs);

    // Orders in ACTIVE, DISPUTE or FIAT_SENT whose deposit has exceeded the hold time
    const orderStatuses = ['ACTIVE', 'DISPUTE', 'FIAT_SENT'];
    const ordersWithDeposit = await Order.find({
      status: { $in: orderStatuses },
      hash: { $ne: null },
      invoice_held_at: { $ne: null, $lte: holdExpiredBefore },
    });

    for (const order of ordersWithDeposit) {
      try {
        if (!order.hash || !order.invoice_held_at) continue;

        await PerOrderIdMutex.instance.runExclusive(
          String(order._id),
          async () => {
            const updatedOrder = await Order.findById(order._id);
            if (!updatedOrder) return;
            if (!orderStatuses.includes(updatedOrder.status)) {
              return;
            }
            if (!updatedOrder.hash || !updatedOrder.invoice_held_at) return;

            // Cancel the deposit ourselves so our LND state is clean (idempotent if node already canceled via CLTV).

            await cancelDeposit({ hash: updatedOrder.hash });

            const isDispute = updatedOrder.status === 'DISPUTE';
            if (isDispute) {
              const dispute = await Dispute.findOne({
                order_id: String(updatedOrder._id),
              });
              if (dispute) {
                dispute.status = 'SELLER_REFUNDED';
                await dispute.save();
              }
            }

            updatedOrder.status = 'DEPOSIT_EXPIRED';
            await updatedOrder.save();

            const buyerUser = await User.findOne({
              _id: updatedOrder.buyer_id,
            });
            const sellerUser = await User.findOne({
              _id: updatedOrder.seller_id,
            });
            if (buyerUser !== null && sellerUser !== null) {
              const i18nCtxBuyer = await getUserI18nContext(buyerUser);
              const i18nCtxSeller = await getUserI18nContext(sellerUser);
              await messages.toBuyerDepositExpiredMessage(
                bot,
                buyerUser,
                updatedOrder,
                i18nCtxBuyer,
              );
              await messages.toSellerDepositExpiredMessage(
                bot,
                sellerUser,
                updatedOrder,
                i18nCtxSeller,
              );
            }

            OrderEvents.orderUpdated(updatedOrder);
            logger.info(`Order ${updatedOrder._id} deposit expired`);
          },
        );
      } catch (error) {
        logger.error(`Error in checkDepositExpired: ${error}`);
      }
    }
  } catch (error) {
    logger.error(`Error in checkDepositExpired: ${error}`);
    throw error;
  }
};

export default checkDepositExpired;
