import { createSlice, createAsyncThunk, createSelector } from '@reduxjs/toolkit';
import api from '../api/axios.js';
import { fetchCart } from './cartSlice.js';

export const fetchWishlist = createAsyncThunk('wishlist/fetch', async (_, { rejectWithValue }) => {
  try { return (await api.get('/wishlist')).data; } catch (e) { return rejectWithValue(e.message); }
});

export const toggleWishlist = createAsyncThunk('wishlist/toggle', async (productId, { rejectWithValue }) => {
  try { return (await api.post(`/wishlist/${productId}`)).data; } catch (e) { return rejectWithValue(e.message); }
});

export const moveWishlistToCart = createAsyncThunk('wishlist/moveToCart', async (productId, { dispatch, rejectWithValue }) => {
  try {
    const { data } = await api.post(`/wishlist/${productId}/move-to-cart`);
    dispatch(fetchCart());
    return data;
  } catch (e) { return rejectWithValue(e.message); }
});

const wishlistSlice = createSlice({
  name: 'wishlist',
  initialState: { wishlist: null, alerts: { priceDrops: [], backInStock: [] }, loading: false },
  reducers: {
    resetWishlist: (state) => {
      state.wishlist = null;
      state.alerts = { priceDrops: [], backInStock: [] };
    },
  },
  extraReducers: (b) => {
    const setPayload = (s, a) => {
      s.wishlist = a.payload?.wishlist || a.payload;
      if (a.payload?.alerts) s.alerts = a.payload.alerts;
    };
    b.addCase(fetchWishlist.fulfilled, setPayload)
      .addCase(toggleWishlist.fulfilled, setPayload)
      .addCase(moveWishlistToCart.fulfilled, setPayload);
  },
});

export const { resetWishlist } = wishlistSlice.actions;

/** Memoized set of wishlisted product ids — only recomputes when the products array changes. */
export const selectWishlistIds = createSelector(
  [(state) => state.wishlist.wishlist?.products],
  (products) => new Set((products || []).map((p) => String(p._id || p)))
);

export default wishlistSlice.reducer;
