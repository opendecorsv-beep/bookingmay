'use client';

import React, { useState, useRef, useEffect } from 'react';
import { CustomerProfile, CskhBillItem } from '@/lib/data';
import { compressReceiptImage, parseReceiptText } from '@/lib/receiptParser';
import { parseReceiptWithGeminiAction, addCskhBillAction } from '@/app/actions';
import { getVietnamTodayString } from '@/lib/bookingUtils';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Camera,
  Upload,
  FileText,
  Sparkles,
  Check,
  AlertCircle,
  Trash2,
  Plus,
  RotateCcw,
  Receipt
} from 'lucide-react';

interface CskhBillScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  prefillPhone?: string;
  prefillName?: string;
  customers: CustomerProfile[];
  onSaved: () => void;
}

function normalizePhone(raw: string): string {
  let s = String(raw || '').replace(/\D/g, '');
  if (s.length === 9 && !s.startsWith('0')) s = '0' + s;
  if (s.startsWith('84') && s.length >= 11) s = '0' + s.slice(2);
  return s;
}

export default function CskhBillScannerModal({
  isOpen,
  onClose,
  prefillPhone = '',
  prefillName = '',
  customers,
  onSaved,
}: CskhBillScannerModalProps) {
  const [mode, setMode] = useState<'image' | 'text'>('image');
  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [pastedText, setPastedText] = useState('');

  // Extracted / Editable Bill Fields (chỉ lưu data chữ, không lưu ảnh)
  const [hasData, setHasData] = useState(false);
  const [phone, setPhone] = useState(prefillPhone);
  const [customerName, setCustomerName] = useState(prefillName);
  const [billCode, setBillCode] = useState('');
  const [tableName, setTableName] = useState('');
  const [date, setDate] = useState(getVietnamTodayString());
  const [timeIn, setTimeIn] = useState('');
  const [timeOut, setTimeOut] = useState('');
  const [guestsCount, setGuestsCount] = useState<string>('');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [note, setNote] = useState('');
  const [items, setItems] = useState<CskhBillItem[]>([]);

  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setPhone(prefillPhone);
      setCustomerName(prefillName);
      setError('');
    }
  }, [isOpen, prefillPhone, prefillName]);

  // Auto-fill customer name when phone matches existing customer
  const handlePhoneChange = (val: string) => {
    setPhone(val);
    const norm = normalizePhone(val);
    if (norm.length >= 9) {
      const found = customers.find((c) => normalizePhone(c.phone) === norm);
      if (found && !customerName) {
        setCustomerName(found.name);
      }
    }
  };

  const resetForm = () => {
    setHasData(false);
    setBillCode('');
    setTableName('');
    setDate(getVietnamTodayString());
    setTimeIn('');
    setTimeOut('');
    setGuestsCount('');
    setDiscountAmount(0);
    setTotalAmount(0);
    setNote('');
    setItems([]);
    setPastedText('');
    setError('');
  };

  const handleFileSelect = async (file: File) => {
    setError('');
    setIsScanning(true);
    try {
      const compressedBase64 = await compressReceiptImage(file);
      const res = await parseReceiptWithGeminiAction({ base64Image: compressedBase64 });
      if (!res.success || !res.result) {
        setError(res.error || 'Không thể bóc tách hóa đơn. Vui lòng thử lại hoặc dán text.');
        return;
      }
      const r = res.result;
      const mappedItems: CskhBillItem[] = (r.items || []).map((it) => ({
        n: it.name,
        q: Number(it.quantity) || 1,
        p: Number(it.unitPrice) || 0,
        t: Number(it.totalPrice) ?? 0,
        f: it.isFood,
      }));
      setItems(mappedItems);
      setBillCode(r.billCode || '');
      setTableName(r.tableName || '');
      setDate(r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : getVietnamTodayString());
      setTimeIn(r.timeIn || '');
      setTimeOut(r.timeOut || '');
      setGuestsCount(r.guestsCount ? String(r.guestsCount) : '');
      setDiscountAmount(Number(r.discountAmount) || 0);
      setTotalAmount(Number(r.totalReceipt) || mappedItems.reduce((s, i) => s + i.t, 0));
      setHasData(true);
    } catch (err: any) {
      setError(err?.message || 'Lỗi xử lý ảnh hóa đơn.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleParseText = () => {
    if (!pastedText.trim()) {
      setError('Vui lòng dán nội dung chữ hóa đơn.');
      return;
    }
    setError('');
    const parsed = parseReceiptText(pastedText);
    const mappedItems: CskhBillItem[] = (parsed.items || []).map((it) => ({
      n: it.name,
      q: Number(it.quantity) || 1,
      p: Number(it.unitPrice) || 0,
      t: Number(it.totalPrice) ?? 0,
      f: it.isFood,
    }));
    setItems(mappedItems);
    setTableName(parsed.tableName || '');
    setDate(parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : getVietnamTodayString());
    setTotalAmount(Number(parsed.totalReceipt) || mappedItems.reduce((s, i) => s + i.t, 0));
    setHasData(true);
  };

  const updateItem = (idx: number, field: keyof CskhBillItem, value: any) => {
    setItems((prev) => {
      const next = [...prev];
      const item = { ...next[idx], [field]: value };
      if (field === 'q' || field === 'p') {
        item.t = (Number(item.q) || 0) * (Number(item.p) || 0);
      }
      next[idx] = item;
      const sum = next.reduce((s, i) => s + (Number(i.t) || 0), 0);
      setTotalAmount(sum);
      return next;
    });
  };

  const removeItem = (idx: number) => {
    setItems((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setTotalAmount(next.reduce((s, i) => s + (Number(i.t) || 0), 0));
      return next;
    });
  };

  const addEmptyItem = () => {
    setItems((prev) => [...prev, { n: '', q: 1, p: 0, t: 0, f: true }]);
    setHasData(true);
  };

  const handleSave = async () => {
    const cleanPhone = normalizePhone(phone);
    if (cleanPhone.length < 9 && !customerName.trim()) {
      setError('Vui lòng nhập SĐT (hoặc Tên khách hàng) để lưu vào hồ sơ CSKH.');
      return;
    }
    setIsSaving(true);
    setError('');
    try {
      const cleanItems = items.filter((i) => i.n.trim() !== '');
      const res = await addCskhBillAction({
        billCode: billCode.trim(),
        phone: cleanPhone || phone.trim(),
        customerName: customerName.trim() || 'Khách hàng',
        tableName: tableName.trim(),
        date: date || getVietnamTodayString(),
        timeIn: timeIn.trim(),
        timeOut: timeOut.trim(),
        guestsCount: guestsCount ? Number(guestsCount) : undefined,
        items: cleanItems,
        discountAmount: Number(discountAmount) || 0,
        totalAmount: Number(totalAmount) || cleanItems.reduce((s, i) => s + i.t, 0),
        note: note.trim(),
      });
      if (!res.success) {
        setError(res.error || 'Lỗi lưu hóa đơn.');
        return;
      }
      resetForm();
      onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Lỗi lưu hóa đơn.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-800">
            <Receipt className="w-5 h-5 text-orange-600" />
            <span>Quét Hóa Đơn Thành Data Chữ (Không Lưu Ảnh)</span>
          </DialogTitle>
          <DialogDescription>
            Chụp hoặc tải ảnh hóa đơn IPOS để AI bóc tách món ăn &amp; chi tiêu. Ảnh chỉ dùng để đọc chữ rồi hủy ngay, không tốn dung lượng Supabase.
          </DialogDescription>
        </DialogHeader>

        {/* Customer Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div>
            <Label className="text-xs font-semibold text-slate-700">Số điện thoại khách hàng *</Label>
            <Input
              value={phone}
              onChange={(e) => handlePhoneChange(e.target.value)}
              placeholder="VD: 0977815829"
              className="mt-1 bg-white h-9 text-sm"
            />
          </div>
          <div>
            <Label className="text-xs font-semibold text-slate-700">Tên khách hàng *</Label>
            <Input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="VD: Anh Huy / Ms. Tâm"
              className="mt-1 bg-white h-9 text-sm"
            />
          </div>
        </div>

        {/* Mode Switch */}
        {!hasData && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <Button
                type="button"
                variant={mode === 'image' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setMode('image')}
                className={mode === 'image' ? 'bg-orange-600 hover:bg-orange-700 text-white' : ''}
              >
                <Camera className="w-4 h-4 mr-1.5" />
                Chụp / Tải Ảnh Hóa Đơn (AI)
              </Button>
              <Button
                type="button"
                variant={mode === 'text' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setMode('text')}
                className={mode === 'text' ? 'bg-orange-600 hover:bg-orange-700 text-white' : ''}
              >
                <FileText className="w-4 h-4 mr-1.5" />
                Dán Text (0 tốn token)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addEmptyItem}
                className="ml-auto"
              >
                <Plus className="w-4 h-4 mr-1" />
                Nhập tay
              </Button>
            </div>

            {mode === 'image' ? (
              <div className="border-2 border-dashed border-orange-200 bg-orange-50/40 rounded-xl p-6 text-center space-y-3">
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
                />

                {isScanning ? (
                  <div className="py-6 space-y-2">
                    <Sparkles className="w-8 h-8 text-orange-500 animate-spin mx-auto" />
                    <p className="text-sm font-semibold text-orange-700">Đang nén ảnh &amp; trích xuất data chữ bằng AI...</p>
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-slate-600">
                      Chọn ảnh hóa đơn từ máy hoặc chụp trực tiếp. Hệ thống tự nén ảnh trước khi gửi để tiết kiệm tối đa quota.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2.5">
                      <Button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="bg-orange-600 hover:bg-orange-700 text-white"
                      >
                        <Camera className="w-4 h-4 mr-1.5" />
                        Chụp Hóa Đơn
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => galleryInputRef.current?.click()}
                      >
                        <Upload className="w-4 h-4 mr-1.5" />
                        Chọn Ảnh Từ Máy
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <textarea
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  rows={6}
                  placeholder="Dán nội dung text hóa đơn (mỗi dòng 1 món)..."
                  className="w-full rounded-xl border border-slate-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
                <Button type="button" onClick={handleParseText} className="bg-orange-600 hover:bg-orange-700 text-white">
                  Phân Tích Text
                </Button>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Extracted / Editable Bill Result */}
        {hasData && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                Đã chuyển thành data chữ ({items.length} món)
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={resetForm} className="text-xs text-slate-500">
                <RotateCcw className="w-3.5 h-3.5 mr-1" />
                Quét lại
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <Label className="text-[11px] text-slate-500">Mã HĐ</Label>
                <Input value={billCode} onChange={(e) => setBillCode(e.target.value)} placeholder="#L3VXY" className="h-8 text-xs" />
              </div>
              <div>
                <Label className="text-[11px] text-slate-500">Bàn / Phòng</Label>
                <Input value={tableName} onChange={(e) => setTableName(e.target.value)} placeholder="MÂY 101 - TẦNG 1" className="h-8 text-xs" />
              </div>
              <div>
                <Label className="text-[11px] text-slate-500">Ngày hóa đơn</Label>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 text-xs" />
              </div>
              <div>
                <Label className="text-[11px] text-slate-500">Giờ vào</Label>
                <Input value={timeIn} onChange={(e) => setTimeIn(e.target.value)} placeholder="17:25" className="h-8 text-xs" />
              </div>
              <div>
                <Label className="text-[11px] text-slate-500">Giờ ra</Label>
                <Input value={timeOut} onChange={(e) => setTimeOut(e.target.value)} placeholder="20:53" className="h-8 text-xs" />
              </div>
              <div>
                <Label className="text-[11px] text-slate-500">Số khách</Label>
                <Input type="number" value={guestsCount} onChange={(e) => setGuestsCount(e.target.value)} placeholder="10" className="h-8 text-xs" />
              </div>
            </div>

            {/* Items Table */}
            <div className="border rounded-xl overflow-hidden">
              <div className="max-h-60 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 text-slate-600 sticky top-0">
                    <tr>
                      <th className="text-left p-2">Tên món</th>
                      <th className="text-center p-2 w-14">SL</th>
                      <th className="text-right p-2 w-24">Đơn giá</th>
                      <th className="text-right p-2 w-24">Thành tiền</th>
                      <th className="w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {items.map((it, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="p-1.5">
                          <Input
                            value={it.n}
                            onChange={(e) => updateItem(idx, 'n', e.target.value)}
                            className="h-7 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <Input
                            type="number"
                            value={it.q}
                            onChange={(e) => updateItem(idx, 'q', Number(e.target.value))}
                            className="h-7 text-xs text-center"
                          />
                        </td>
                        <td className="p-1.5">
                          <Input
                            type="number"
                            value={it.p}
                            onChange={(e) => updateItem(idx, 'p', Number(e.target.value))}
                            className="h-7 text-xs text-right"
                          />
                        </td>
                        <td className="p-1.5">
                          <Input
                            type="number"
                            value={it.t}
                            onChange={(e) => updateItem(idx, 't', Number(e.target.value))}
                            className="h-7 text-xs text-right font-semibold"
                          />
                        </td>
                        <td className="p-1 text-center">
                          <button
                            type="button"
                            onClick={() => removeItem(idx)}
                            className="text-slate-400 hover:text-rose-600 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="bg-slate-50 px-3 py-2 border-t flex flex-wrap items-center justify-between gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={addEmptyItem} className="h-7 text-xs text-orange-600">
                  <Plus className="w-3.5 h-3.5 mr-1" /> Thêm món
                </Button>
                <div className="flex items-center gap-4 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Giảm giá:</span>
                    <Input
                      type="number"
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(Number(e.target.value) || 0)}
                      className="h-7 w-24 text-xs text-right"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-700">Tổng tiền:</span>
                    <Input
                      type="number"
                      value={totalAmount}
                      onChange={(e) => setTotalAmount(Number(e.target.value) || 0)}
                      className="h-7 w-28 text-xs text-right font-bold text-orange-700"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div>
              <Label className="text-[11px] text-slate-500">Ghi chú thêm (nếu có)</Label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Khách thích ngồi góc yên tĩnh, không hành..." className="h-8 text-xs mt-1" />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button type="button" variant="outline" onClick={onClose}>Hủy</Button>
              <Button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Check className="w-4 h-4 mr-1.5" />
                {isSaving ? 'Đang lưu...' : 'Lưu Hóa Đơn (Chỉ Lưu Chữ)'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
