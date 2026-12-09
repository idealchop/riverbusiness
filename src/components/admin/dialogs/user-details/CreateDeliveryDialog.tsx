
'use client';

import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DatePickerField } from '@/components/ui/date-picker-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { AppUser, Delivery } from '@/lib/types';
import { useAuth, useFirestore, useStorage } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { doc, getDoc, getDocs, setDoc, deleteDoc, writeBatch, collection, serverTimestamp, query, where, arrayUnion, Timestamp } from 'firebase/firestore';
import { OPEN_REFILL_STATUSES, refillRequestsFulfilledByDelivery } from '@/lib/refill-complete';
import { uploadFileWithProgress } from '@/lib/storage-utils';
import { datePickerValueForStoredDelivery, manilaCalendarDayIso } from '@/lib/billing-period';
import { FileText, Trash2 } from 'lucide-react';

const deliverySchema = z.object({
    id: z.string().min(1, "Tracking # is required."),
    date: z.date({ required_error: "A date is required." }),
    volumeContainers: z.coerce.number().min(1, "Must be at least 1."),
    status: z.enum(['Delivered', 'In Transit', 'Pending']),
    adminNotes: z.string().nullish(),
});
type DeliveryFormValues = z.infer<typeof deliverySchema>;

interface CreateDeliveryDialogProps {
    isOpen: boolean;
    onOpenChange: (isOpen: boolean) => void;
    deliveryToEdit: Delivery | null;
    user: AppUser;
    parentUser: AppUser | null;
}

const containerToLiter = (containers: number) => (containers || 0) * 19.5;

export function CreateDeliveryDialog({ isOpen, onOpenChange, deliveryToEdit, user, parentUser }: CreateDeliveryDialogProps) {
    const { toast } = useToast();
    const firestore = useFirestore();
    const storage = useStorage();
    const auth = useAuth();

    const [proofFile, setProofFile] = useState<File | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);

    const deliveryForm = useForm<DeliveryFormValues>({ resolver: zodResolver(deliverySchema), defaultValues: { status: 'Pending', volumeContainers: 1 } });

    useEffect(() => {
        if (isOpen) {
            if (deliveryToEdit) {
                deliveryForm.reset({
                    id: deliveryToEdit.id,
                    date: datePickerValueForStoredDelivery(deliveryToEdit.date),
                    volumeContainers: deliveryToEdit.volumeContainers,
                    status: deliveryToEdit.status,
                    adminNotes: deliveryToEdit.adminNotes ?? '',
                });
            } else {
                const defaultId = `D-${Date.now().toString().slice(-6)}`;
                deliveryForm.reset({ id: defaultId, status: 'Pending', volumeContainers: 1, date: datePickerValueForStoredDelivery(new Date()), adminNotes: '' });
            }
        } else {
            setProofFile(null);
            setIsSubmitting(false);
            setIsDeleting(false);
        }
    }, [isOpen, deliveryToEdit, deliveryForm]);

    const deliveryDate = deliveryForm.watch('date');

    const handleInvalid = () => {
        toast({ variant: 'destructive', title: 'Check the form', description: 'Some fields need fixing before saving.' });
    };

    const handleCreateDelivery = async (values: DeliveryFormValues) => {
        if (!firestore || !auth?.currentUser || !storage) return;
        setIsSubmitting(true);

        const { id: deliveryId, ...restOfValues } = values;
        const isUpdate = !!deliveryToEdit;
        const isBranch = user.accountType === 'Branch' && user.parentId;
        
        try {
             if (!isUpdate) {
                const newDocRef = doc(firestore, 'users', user.id, 'deliveries', deliveryId);
                const docSnap = await getDoc(newDocRef);
                if (docSnap.exists()) {
                    toast({
                        variant: 'destructive',
                        title: 'Tracking # Exists',
                        description: `A delivery with ID ${deliveryId} already exists. Please use a unique ID.`,
                    });
                    setIsSubmitting(false);
                    return;
                }
            }

            let pricePerLiter = user.plan?.price || 0;
            if (isBranch && parentUser && parentUser.plan) {
                pricePerLiter = parentUser.plan.price || 0;
            }
            
            const liters = containerToLiter(values.volumeContainers);
            const amount = liters * pricePerLiter;

            const deliveryData: Partial<Delivery> = {
                ...restOfValues,
                adminNotes: restOfValues.adminNotes ?? '',
                id: deliveryId,
                userId: user.id,
                date: manilaCalendarDayIso(values.date),
                liters,
                amount,
            };

            if (isBranch) {
                deliveryData.parentId = user.parentId;
            }

            if (proofFile) {
                setUploadProgress(0);
                const filePath = `admin_uploads/${auth.currentUser.uid}/proofs_for/${user.id}/${deliveryId}-${Date.now()}-${proofFile.name}`;
                const downloadURL = await uploadFileWithProgress(storage, auth, filePath, proofFile, {}, setUploadProgress);
                deliveryData.proofOfDeliveryUrl = downloadURL;
                toast({ title: 'Proof upload complete.' });
            }
            
            const batch = writeBatch(firestore);
            const deliveryRef = doc(firestore, 'users', user.id, 'deliveries', deliveryId);
            batch.set(deliveryRef, deliveryData, { merge: true });

            // --- NOTIFICATION LOGIC ---
            // 1. Notification for the user receiving the delivery
            const userNotifRef = doc(collection(firestore, 'users', user.id, 'notifications'));
            batch.set(userNotifRef, {
                type: 'delivery',
                title: 'Delivery Scheduled',
                description: `A new delivery of ${values.volumeContainers} containers has been scheduled.`,
                data: { deliveryId: deliveryId },
                date: serverTimestamp(),
                isRead: false,
                userId: user.id
            });

            // 2. Notification for the Admin
            const adminNotifRef = doc(collection(firestore, 'users', auth.currentUser.uid, 'notifications'));
            batch.set(adminNotifRef, {
                type: 'delivery',
                title: 'Delivery Created',
                description: `A delivery for ${user.businessName} has been scheduled.`,
                data: { userId: user.id, deliveryId: deliveryId },
                date: serverTimestamp(),
                isRead: false,
                userId: auth.currentUser.uid
            });

            // If it's a branch, create parent-side records and notification
            if (isBranch && user.parentId) {
                const parentDeliveryRef = doc(firestore, 'users', user.parentId, 'branchDeliveries', deliveryId);
                batch.set(parentDeliveryRef, deliveryData, { merge: true });

                // 3. Notification for the Parent account
                const parentNotifRef = doc(collection(firestore, 'users', user.parentId, 'notifications'));
                batch.set(parentNotifRef, {
                    type: 'delivery',
                    title: 'Branch Consumption',
                    description: `₱${amount.toFixed(2)} deducted for delivery to ${user.businessName}.`,
                    data: { deliveryId: deliveryId, branchUserId: user.id },
                    date: serverTimestamp(),
                    isRead: false,
                    userId: user.parentId
                });
            }
            
            // A delivered order closes the customer's open refill requests, so the customer can request again.
            let closedRequests = 0;
            if (values.status === 'Delivered' && deliveryToEdit?.status !== 'Delivered') {
                try {
                    const openSnap = await getDocs(query(
                        collection(firestore, 'users', user.id, 'refillRequests'),
                        where('status', 'in', [...OPEN_REFILL_STATUSES]),
                    ));
                    const fulfilled = new Set(refillRequestsFulfilledByDelivery(
                        openSnap.docs.map((d) => ({ id: d.id, ...(d.data() as { status?: unknown; requestedAt?: unknown }) })),
                        deliveryData.date as string,
                    ));
                    openSnap.docs.filter((d) => fulfilled.has(d.id)).forEach((d) => {
                        batch.update(d.ref, {
                            status: 'Completed',
                            statusHistory: arrayUnion({ status: 'Completed', timestamp: Timestamp.now() }),
                        });
                        closedRequests += 1;
                    });
                } catch (error) {
                    console.error('Could not close open refill requests:', error);
                }
            }

            await batch.commit();
            
            toast({
                title: isUpdate ? "Delivery Updated" : "Delivery Created",
                description: closedRequests > 0 ? `${closedRequests} open refill request${closedRequests > 1 ? 's' : ''} marked completed.` : undefined,
            });
            onOpenChange(false);

        } catch (error) {
            console.error("Delivery operation failed:", error);
            toast({ variant: 'destructive', title: "Operation Failed" });
        } finally {
            setIsSubmitting(false);
            setUploadProgress(0);
            setProofFile(null);
        }
    };

    const handleDeleteDelivery = async () => {
        if (!firestore || !deliveryToEdit || !user) return;
        setIsDeleting(true);
        const isBranch = user.accountType === 'Branch' && user.parentId;
        
        try {
            const batch = writeBatch(firestore);
            const deliveryRef = doc(firestore, 'users', user.id, 'deliveries', deliveryToEdit.id);
            batch.delete(deliveryRef);

            if (isBranch && user.parentId) {
                const parentDeliveryRef = doc(firestore, 'users', user.parentId, 'branchDeliveries', deliveryToEdit.id);
                batch.delete(parentDeliveryRef);
            }

            await batch.commit();
            
            toast({ title: 'Delivery Deleted', description: 'The delivery record has been removed.' });
            onOpenChange(false);
        } catch (error) {
            console.error("Error deleting delivery:", error);
            toast({ variant: 'destructive', title: 'Deletion Failed' });
        } finally {
            setIsDeleting(false);
        }
    };
    
    return (
        <AlertDialog>
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[92dvh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{deliveryToEdit ? 'Edit' : 'Create'} Delivery</DialogTitle>
                </DialogHeader>
                <form onSubmit={deliveryForm.handleSubmit(handleCreateDelivery, handleInvalid)} className="space-y-4 py-4">
                    <div>
                        <Label htmlFor="trackingNumber">Tracking Number</Label>
                        <Input id="trackingNumber" {...deliveryForm.register('id')} disabled={!!deliveryToEdit || isSubmitting} />
                        {deliveryForm.formState.errors.id && <p className="text-sm text-destructive">{deliveryForm.formState.errors.id.message}</p>}
                    </div>
                    <div>
                        <Label htmlFor="deliveryDate">Delivery Date</Label>
                        <DatePickerField
                            id="deliveryDate"
                            value={deliveryDate}
                            onChange={(date) => deliveryForm.setValue('date', date, { shouldDirty: true, shouldValidate: true })}
                            disabled={isSubmitting}
                            aria-invalid={!!deliveryForm.formState.errors.date}
                        />
                        {deliveryForm.formState.errors.date && <p className="text-sm text-destructive">{deliveryForm.formState.errors.date.message}</p>}
                    </div>
                    <div>
                        <Label htmlFor="volumeContainers">Volume (containers)</Label>
                        <Input id="volumeContainers" type="number" {...deliveryForm.register('volumeContainers')} disabled={isSubmitting}/>
                        {deliveryForm.formState.errors.volumeContainers && <p className="text-sm text-destructive">{deliveryForm.formState.errors.volumeContainers.message}</p>}
                    </div>
                    <div>
                        <Label htmlFor="status">Status</Label>
                        <Select onValueChange={(value) => deliveryForm.setValue('status', value as DeliveryFormValues['status'], { shouldDirty: true })} value={deliveryForm.watch('status')} disabled={isSubmitting}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="Pending">Pending</SelectItem>
                                <SelectItem value="In Transit">In Transit</SelectItem>
                                <SelectItem value="Delivered">Delivered</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div>
                        <Label htmlFor="adminNotes">Admin Notes</Label>
                        <Textarea id="adminNotes" {...deliveryForm.register('adminNotes')} disabled={isSubmitting}/>
                    </div>
                    <div>
                        <Label>Proof of Delivery</Label>
                        {deliveryToEdit?.proofOfDeliveryUrl && !proofFile ? (
                            <div className="flex items-center gap-2 text-sm p-2 bg-muted rounded-md">
                                <FileText className="h-4 w-4" />
                                <a href={deliveryToEdit.proofOfDeliveryUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline flex-1 truncate">View current proof</a>
                            </div>
                        ) : <p className="text-xs text-muted-foreground mt-1">No proof uploaded yet.</p>}
                        <Input
                            id="proof-upload"
                            type="file"
                            onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                            className="mt-2"
                            disabled={isSubmitting}
                        />
                        {uploadProgress > 0 && <Progress value={uploadProgress} className="mt-2 h-1" />}
                        {proofFile && <p className="text-xs text-muted-foreground mt-1">New file selected: {proofFile.name}</p>}
                    </div>
                    <DialogFooter className="flex-row justify-between w-full pt-4">
                        <div>
                            {deliveryToEdit && (
                                <AlertDialogTrigger asChild>
                                    <Button type="button" variant="destructive" disabled={isSubmitting || isDeleting}>
                                        <Trash2 className="mr-2 h-4 w-4" /> Delete
                                    </Button>
                                </AlertDialogTrigger>
                            )}
                        </div>
                        <div className="flex gap-2">
                            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting || isDeleting}>Cancel</Button>
                            <Button type="submit" disabled={isSubmitting || isDeleting}>
                                {isSubmitting ? 'Saving...' : (deliveryToEdit ? 'Save Changes' : 'Create Delivery')}
                            </Button>
                        </div>
                    </DialogFooter>
                </form>
            </DialogContent>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                    <AlertDialogDescription>
                        This will permanently delete the delivery record with Tracking # {deliveryToEdit?.id}. This action cannot be undone.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDeleteDelivery} disabled={isDeleting}>
                        {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </Dialog>
        </AlertDialog>
    );
}

    