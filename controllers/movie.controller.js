const Movie = require('../models/movie');
const { sendSuccess, sendError } = require('../utils/response');
const { escapeRegex, parsePagination, buildPagination } = require('../utils/query');

// GET /movies
exports.getMovies = async (req, res, next) => {
    try {
        const { search, status, genre } = req.query;
        const pagination = parsePagination(req.query);
        const query = {};

        if (search) {
            query.title = { $regex: escapeRegex(String(search).trim()), $options: 'i' };
        }
        if (status) query.status = String(status);
        if (genre) query.genre = { $in: [String(genre)] };

        const [movies, total] = await Promise.all([
            Movie.find(query)
                .sort({ releaseDate: -1, _id: 1 })
                .skip(pagination.skip)
                .limit(pagination.limit),
            Movie.countDocuments(query)
        ]);

        sendSuccess(res, {
            movies,
            pagination: buildPagination(pagination, total)
        });
    } catch (err) {
        next(err);
    }
};

// GET /movies/:movieId
exports.getMovie = async (req, res, next) => {
    try {
        const movie = await Movie.findById(req.params.movieId);
        if (!movie) return sendError(res, 'Phim không tồn tại.', 404);
        sendSuccess(res, { movie });
    } catch (err) {
        next(err);
    }
};

// POST /movies (admin)
exports.createMovie = async (req, res, next) => {
    try {
        const movie = await Movie.create(req.body);
        sendSuccess(res, { movie }, 'Movie created', 201);
    } catch (err) {
        next(err);
    }
};

// PUT /movies/:movieId (admin)
exports.updateMovie = async (req, res, next) => {
    try {
        const movie = await Movie.findByIdAndUpdate(
            req.params.movieId,
            req.body,
            { returnDocument: 'after', runValidators: true }
        );
        if (!movie) return sendError(res, 'Phim không tồn tại.', 404);
        sendSuccess(res, { movie }, 'Movie updated');
    } catch (err) {
        next(err);
    }
};

// DELETE /movies/:movieId (admin) - soft delete
exports.deleteMovie = async (req, res, next) => {
    try {
        const movie = await Movie.findByIdAndUpdate(
            req.params.movieId,
            { status: 'ended' },
            { returnDocument: 'after' }
        );
        if (!movie) return sendError(res, 'Phim không tồn tại.', 404);
        sendSuccess(res, { movie }, 'Movie deleted (soft)');
    } catch (err) {
        next(err);
    }
};
