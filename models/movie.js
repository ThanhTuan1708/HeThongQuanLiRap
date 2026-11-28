const mongoose = require('mongoose');

const movieSchema = new mongoose.Schema({
    title: {
        type: String,
        required: [true, 'Tên phim là bắt buộc']
    },
    slug: {
        type: String,
        unique: true
    },
    description: {
        type: String
    },
    genre: [{
        type: String
    }],
    durationMinutes: {
        type: Number,
        required: [true, 'Thời lượng phim là bắt buộc']
    },
    language: {
        type: String,
        default: 'Vietnamese'
    },
    subtitle: {
        type: String
    },
    director: {
        type: String
    },
    cast: [{
        type: String
    }],
    posterUrl: {
        type: String
    },
    trailerUrl: {
        type: String
    },
    releaseDate: {
        type: Date
    },
    endDate: {
        type: Date
    },
    ageRating: {
        type: String,
        enum: ['P', 'C13', 'C16', 'C18'],
        default: 'P'
    },
    status: {
        type: String,
        enum: ['coming_soon', 'now_showing', 'ended'],
        default: 'coming_soon'
    }
}, {
    timestamps: true
});

// Chuyển tiêu đề (kể cả tiếng Việt có dấu) thành slug: "Lật Mặt 7" -> "lat-mat-7"
const slugify = (text) => String(text)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

// Tự tạo slug từ title nếu chưa có, đảm bảo không trùng
movieSchema.pre('save', async function () {
    if (this.slug || !this.title) return;

    const baseSlug = slugify(this.title) || 'phim';
    let slug = baseSlug;
    let suffix = 1;
    while (await this.constructor.exists({ slug, _id: { $ne: this._id } })) {
        suffix += 1;
        slug = `${baseSlug}-${suffix}`;
    }
    this.slug = slug;
});

movieSchema.index({ status: 1, releaseDate: -1 });

movieSchema.statics.slugify = slugify;

module.exports = mongoose.model('Movie', movieSchema);
