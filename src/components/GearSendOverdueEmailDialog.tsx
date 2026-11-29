import React, {useMemo, useState} from "react";
import {Dialog, DialogTitle, DialogActions, Button, Typography, List, ListItem} from "@mui/material";
import {useGear} from "../providers/GearProvider";
import {BlurBackDrop} from "./HelperComponents";
import {GearProps} from "../utils/types";

export const isGearOverdue = (gear: GearProps, now = Date.now()) =>
    Boolean(
        gear.current_reservation &&
            gear.reservationDetails &&
            gear.reservationDetails.due_date < now &&
            gear.memberDetails
    );

type OverdueEmailPreview = {memberId: string; name: string; email: string; gear: GearProps[]};

type GearSendOverdueEmailDialogProps = {
    open: boolean;
    onClose: () => void;
};

const GearSendOverdueEmailDialog: React.FC<GearSendOverdueEmailDialogProps> = ({open, onClose}) => {
    const {gearData, retrieveGearItem, handleSendOverdueEmails, gearRowSelectionModel} = useGear();
    const [isSending, setIsSending] = useState(false);

    const selectedGear = gearRowSelectionModel
        .map((id) => retrieveGearItem(id.toString()))
        .filter(Boolean) as GearProps[];

    // Mirrors the server: one email per member, listing all of their overdue gear
    const {previews, skippedCount} = useMemo(() => {
        const now = Date.now();
        const selectedOverdue = selectedGear.filter((gear) => isGearOverdue(gear, now));
        const memberIds = new Set(selectedOverdue.map((gear) => gear.memberDetails!._id));

        const byMember = new Map<string, OverdueEmailPreview>();
        gearData
            .filter((gear) => isGearOverdue(gear, now) && memberIds.has(gear.memberDetails!._id))
            .forEach((gear) => {
                const member = gear.memberDetails!;
                const entry = byMember.get(member._id) || {
                    memberId: member._id,
                    name: member.name,
                    email: member.email,
                    gear: []
                };
                entry.gear.push(gear);
                byMember.set(member._id, entry);
            });

        return {
            previews: Array.from(byMember.values()),
            skippedCount: selectedGear.length - selectedOverdue.length
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gearData, gearRowSelectionModel, open]);

    // Don't let a stray click close the dialog mid-send
    const handleClose = () => {
        if (!isSending) onClose();
    };

    const handleConfirm = async () => {
        setIsSending(true);
        try {
            await handleSendOverdueEmails(selectedGear);
        } finally {
            setIsSending(false);
        }
        onClose();
    };

    return (
        <Dialog
            open={open}
            onClose={handleClose}
            fullWidth={true}
            maxWidth={"sm"}
            slots={{backdrop: BlurBackDrop}}
            slotProps={{
                backdrop: {
                    open: open,
                    onClose: handleClose
                }
            }}
        >
            <DialogTitle sx={{px: 3, fontWeight: "bold", fontSize: "24px"}}>
                Send Overdue Email
            </DialogTitle>

            <Typography color="textSecondary" sx={{px: 3, pb: 1}}>
                {previews.length} {previews.length === 1 ? "member" : "members"} will get one email
                each from gear@excursionclubucsb.org listing all of their overdue gear. Last
                Contacted will be set to today for each one.
            </Typography>

            <List sx={{pt: 0, px: 2}}>
                {previews.map((preview) => (
                    <ListItem
                        key={preview.memberId}
                        sx={{flexDirection: "column", alignItems: "flex-start"}}
                    >
                        <Typography fontWeight={600}>
                            {preview.name || "(no name)"}
                            <Typography component="span" color="textSecondary">
                                {` — ${preview.email || "no email on file, will be skipped"}`}
                            </Typography>
                        </Typography>
                        <ul className="list-disc pl-6 m-0">
                            {preview.gear.map((gear) => (
                                <li key={gear._id}>
                                    <Typography color="textSecondary" fontSize="14px">
                                        {gear.gear_name}
                                    </Typography>
                                </li>
                            ))}
                        </ul>
                    </ListItem>
                ))}
            </List>

            {skippedCount > 0 && (
                <Typography color="textSecondary" sx={{px: 3, pb: 1, fontSize: "14px"}}>
                    {skippedCount} selected {skippedCount === 1 ? "item is" : "items are"} not
                    overdue and will be skipped.
                </Typography>
            )}

            <DialogActions>
                <Button onClick={onClose} variant="contained" color="primary" disabled={isSending}>
                    Cancel
                </Button>
                <Button
                    onClick={handleConfirm}
                    variant="contained"
                    color="primary"
                    disabled={isSending || previews.length === 0}
                >
                    {isSending ? "Sending…" : "Send Overdue Email"}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default GearSendOverdueEmailDialog;
