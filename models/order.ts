import mongoose, { Document, Schema } from 'mongoose';

export interface IOrder extends Document {
  _id: string;
  description?: string;
  amount: number;
  max_amount: number;
  min_amount: number;
  fee: number;
  bot_fee: number;
  community_fee: number;
  routing_fee: number;
  payment_address: string | null;    // Monero subaddress for receiving deposit
  address_index: number | null;       // subaddress index for tracking
  payment_id: string | null;          // unique ID for this payment
  creator_id: string;
  seller_id: string | null;
  buyer_id: string | null;
  buyer_address: string;              // buyer's Monero address for payout
  buyer_tx_hash: string | null;       // payout tx hash
  buyer_dispute_token: string;
  seller_dispute_token: string;
  buyer_dispute: boolean;
  seller_dispute: boolean;
  buyer_cooperativecancel: boolean;
  seller_cooperativecancel: boolean;
  canceled_by: string;
  action_by: string;
  previous_dispute_status: string;
  status: string;
  type: string;
  fiat_amount?: number;
  fiat_code: string;
  payment_method: string;
  created_at: Date;
  invoice_held_at: Date;
  taken_at: Date | null;
  tg_chat_id: string;
  tg_order_message: string;
  tg_channel_message1: string | null;
  range_parent_id: string;
  price_from_api: boolean;
  price_margin: number;
  calculated: boolean;
  admin_warned: boolean;
  paid_hold_buyer_address_updated: boolean;
  community_id: string;
  is_frozen: boolean;
  is_public: boolean;
  random_image: string;
  settled_by_admin?: boolean;
}

const orderSchema = new Schema<IOrder, mongoose.Model<IOrder>>({
  description: { type: String, required: true },
  amount: {
    // amount in piconero (XMR atomic unit, 1 XMR = 10^12 piconero)
    type: Number,
    min: 0,
  },
  max_amount: {
    // max amount in fiat
    type: Number,
    min: 0,
  },
  min_amount: {
    // min amount in fiat
    type: Number,
    min: 0,
  },
  fee: { type: Number, min: 0 },
  bot_fee: { type: Number, min: 0 }, // bot MAX_FEE at the moment of order creation
  community_fee: { type: Number, min: 0 }, // community FEE_PERCENT at the moment of order creation
  routing_fee: { type: Number, min: 0, default: 0 },
  payment_address: {
    type: String,
    index: {
      unique: true,
      partialFilterExpression: { payment_address: { $type: 'string' } },
    },
  }, // Monero subaddress for deposit
  address_index: {
    type: Number,
    index: {
      unique: true,
      partialFilterExpression: { address_index: { $type: 'number' } },
    },
  }, // subaddress index
  payment_id: { type: String }, // unique tracking ID
  creator_id: { type: String },
  seller_id: { type: String },
  buyer_id: { type: String },
  buyer_address: { type: String },     // buyer's Monero payout address
  buyer_tx_hash: { type: String },      // payout transaction hash
  buyer_dispute_token: { type: String },
  seller_dispute_token: { type: String },
  buyer_dispute: { type: Boolean, default: false },
  seller_dispute: { type: Boolean, default: false },
  buyer_cooperativecancel: { type: Boolean, default: false },
  seller_cooperativecancel: { type: Boolean, default: false },
  canceled_by: { type: String },
  action_by: { type: String },
  previous_dispute_status: {
    type: String,
    enum: [
      'ACTIVE', //  order taken
      'FIAT_SENT', // buyer indicates the fiat payment is already done
    ],
  },
  status: {
    type: String,
    enum: [
      'WAITING_DEPOSIT', // buyer waiting for seller to lock XMR deposit
      'WAITING_BUYER_ADDRESS', // seller waiting for buyer's Monero payout address
      'PENDING', // order published on CHANNEL but not taken yet
      'ACTIVE', //  order taken
      'FIAT_SENT', // buyer indicates the fiat payment is already done
      'CLOSED', // order closed
      'DISPUTE', // one of the parties started a dispute
      'CANCELED',
      'SUCCESS',
      'XMR_SENT', // seller released XMR to buyer
      'CANCELED_BY_ADMIN',
      'EXPIRED',
      'FROZEN',
      'DEPOSIT_EXPIRED', // deposit window expired before XMR received
    ],
  },
  settled_by_admin: { type: Boolean, default: false },
  type: { type: String },
  fiat_amount: { type: Number, min: 1 }, // amount in fiat
  fiat_code: { type: String },
  payment_method: { type: String, required: true },
  created_at: { type: Date, default: Date.now },
  invoice_held_at: { type: Date },
  taken_at: { type: Date },
  tg_chat_id: { type: String },
  tg_order_message: { type: String },
  tg_channel_message1: { type: String },
  range_parent_id: { type: String }, // If the order have a parent we save the Id
  price_from_api: { type: Boolean },
  price_margin: { type: Number, default: 0 },
  calculated: { type: Boolean, default: false },
  admin_warned: { type: Boolean, default: false }, // We set this to true when the bot warns admins the order is about to expire
  paid_hold_buyer_address_updated: { type: Boolean, default: false }, // We set this to true when buyer executes /setinvoice on a order XMR_SENT
  community_id: { type: String },
  is_public: { type: Boolean, default: true },
  is_frozen: { type: Boolean, default: false },
  random_image: { type: String },
});

export default mongoose.model<IOrder>('Order', orderSchema);
