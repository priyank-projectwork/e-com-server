const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
      description: 'Unique product identifier (UUID)'
    },
    actual_price: {
      type: String,
      trim: true
    },
    average_rating: {
      type: String,
      trim: true
    },
    brand: {
      type: String,
      trim: true,
      index: true
    },
    category: {
      type: String,
      trim: true,
      index: true
    },
    crawled_at: {
      type: String
    },
    description: {
      type: String
    },
    discount: {
      type: String
    },
    images: {
      type: [String],
      default: []
    },
    out_of_stock: {
      type: Boolean,
      default: false
    },
    pid: {
      type: String,
      trim: true,
      index: true
    },
    product_details: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    seller: {
      type: String,
      trim: true
    },
    selling_price: {
      type: String,
      trim: true
    },
    sub_category: {
      type: String,
      trim: true,
      index: true
    },
    title: {
      type: String,
      trim: true
    },
    url: {
      type: String
    }
  },
  {
    timestamps: true,
    strict: false,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

// Compound index for fast cursor pagination with brand filtering
productSchema.index({ brand: 1, _id: 1 });

// Text index on title, brand, and description for full-text search capability
productSchema.index({ title: 'text', brand: 'text', description: 'text' });

const Product = mongoose.model('Product', productSchema);

module.exports = Product;
